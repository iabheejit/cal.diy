import { stringify } from "node:querystring";
import dayjs from "@calcom/dayjs";
import { getLocation } from "@calcom/lib/CalEventParser";
import { readCredentialKey, toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";
import { ErrorCode } from "@calcom/lib/errorCodes";
import { ErrorWithCode } from "@calcom/lib/errors";
import logger from "@calcom/lib/logger";
import { safeStringify } from "@calcom/lib/safeStringify";
import prisma from "@calcom/prisma";
import type {
  Calendar,
  CalendarEvent,
  CalendarServiceEvent,
  EventBusyDate,
  GetAvailabilityParams,
  IntegrationCalendar,
  NewCalendarEventType,
} from "@calcom/types/Calendar";
import type { CredentialPayload } from "@calcom/types/Credential";
import getAppKeysFromSlug from "../../_utils/getAppKeysFromSlug";
import { invalidateCredential } from "../../_utils/invalidateCredential";
import type { FreeBusy, ZohoAuthCredentials, ZohoCalendarListResp, ZohoEvent } from "../types/ZohoCalendar";
import { appKeysSchema as zohoKeysSchema } from "../zod";
import { resolveZohoDataCentre } from "./dataCentres";
import { isZohoDateOnly, parseZohoDate, parseZohoDateTime } from "./parseZohoDate";
import { requestZohoToken, ZOHO_TIMEOUT_MS } from "./requestZohoToken";

const DAY_MS = 24 * 60 * 60 * 1000;
// Zoho rejects ranges over 31 days, and each chunk is padded by a day on both sides
const CHUNK_MS = 28 * DAY_MS;
const REFRESH_MARGIN_MS = 60 * 1000;
const ZOHO_DATE_FORMAT = "YYYYMMDD[T]HHmmss[Z]";
// Free/busy documents no zone suffix; the day of padding on each side covers how Zoho reads it
const ZOHO_FREEBUSY_FORMAT = "YYYYMMDD[T]HHmmss";

// Enough for a single replica: parallel requests for one credential share one refresh
const tokenRefreshes = new Map<number, Promise<ZohoAuthCredentials>>();

const isFresh = (credentials: ZohoAuthCredentials) =>
  credentials.expires_in * 1000 - REFRESH_MARGIN_MS > Date.now();

const isGone = (response: Response) => response.status === 404 || response.status === 410;

const zohoError = (message: string) => new ErrorWithCode(ErrorCode.InternalServerError, message);

const getDataCentre = (credentials: ZohoAuthCredentials) => {
  const dataCentre = resolveZohoDataCentre(credentials.server_location);
  if (!dataCentre) throw zohoError("Unsupported Zoho data centre");
  return dataCentre;
};

class ZohoCalendarService implements Calendar {
  private integrationName = "";
  private log: typeof logger;
  private credentialId: number;
  auth: { getToken: () => Promise<ZohoAuthCredentials> };

  constructor(credential: CredentialPayload) {
    this.integrationName = "zoho_calendar";
    this.credentialId = credential.id;
    this.auth = this.zohoAuth(credential);
    this.log = logger.getSubLogger({
      prefix: [`[[lib] ${this.integrationName}`],
    });
  }

  private zohoAuth = (credential: CredentialPayload) => {
    let zohoCredentials: ZohoAuthCredentials | undefined;

    return {
      getToken: async () => {
        zohoCredentials ??= readCredentialKey(credential) as ZohoAuthCredentials;
        if (isFresh(zohoCredentials)) return zohoCredentials;

        let refresh = tokenRefreshes.get(credential.id);
        if (!refresh) {
          refresh = this.refreshAccessToken(credential.id).finally(() =>
            tokenRefreshes.delete(credential.id)
          );
          tokenRefreshes.set(credential.id, refresh);
        }
        zohoCredentials = await refresh;
        return zohoCredentials;
      },
    };
  };

  private refreshAccessToken = async (credentialId: number): Promise<ZohoAuthCredentials> => {
    // Another request may have refreshed since this instance was built
    const row = await prisma.credential.findUnique({
      where: { id: credentialId },
      select: { type: true, key: true, encryptedKey: true },
    });
    if (!row) throw zohoError("Zoho credential no longer exists");

    const stored = readCredentialKey({ id: credentialId, ...row }) as ZohoAuthCredentials;
    if (isFresh(stored)) return stored;

    const { accountsHost } = getDataCentre(stored);
    const { client_id, client_secret } = zohoKeysSchema.parse(await getAppKeysFromSlug("zohocalendar"));
    const { token, status, errorCode } = await requestZohoToken(accountsHost, {
      client_id,
      client_secret,
      grant_type: "refresh_token",
      refresh_token: stored.refresh_token,
    });

    if (!token) {
      this.log.error("Error refreshing zoho token", safeStringify({ credentialId, status, errorCode }));
      // Zoho's answer for a revoked or unknown refresh token, so only reconnecting helps
      if (errorCode === "invalid_code") await invalidateCredential(credentialId);
      throw zohoError(`Unable to refresh the Zoho token for credential ${credentialId}`);
    }

    const key: ZohoAuthCredentials = {
      access_token: token.access_token,
      refresh_token: stored.refresh_token,
      expires_in: Math.round(Date.now() / 1000 + token.expires_in),
      server_location: stored.server_location,
    };
    await prisma.credential.update({
      where: { id: credentialId },
      data: toStoredCredentialKey({ type: row.type, key }),
    });
    return key;
  };

  private fetcher = async (endpoint: string, init?: RequestInit | undefined) => {
    const credentials = await this.auth.getToken();
    return fetch(`https://${getDataCentre(credentials).calendarHost}/api/v1${endpoint}`, {
      method: "GET",
      ...init,
      headers: {
        Authorization: `Bearer ${credentials.access_token}`,
        "Content-Type": "application/json",
        ...init?.headers,
      },
      signal: AbortSignal.timeout(ZOHO_TIMEOUT_MS),
    });
  };

  private getUserInfo = async () => {
    const credentials = await this.auth.getToken();
    const response = await fetch(`https://${getDataCentre(credentials).accountsHost}/oauth/user/info`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${credentials.access_token}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(ZOHO_TIMEOUT_MS),
    });

    return this.handleData(response, "/oauth/user/info");
  };

  async createEvent(event: CalendarServiceEvent): Promise<NewCalendarEventType> {
    let eventId = "";
    let eventRespData;
    const [mainHostDestinationCalendar] = event.destinationCalendar ?? [];
    const calendarId = mainHostDestinationCalendar?.externalId;
    if (!calendarId) {
      throw new Error("no calendar id");
    }

    try {
      const query = stringify({
        eventdata: JSON.stringify(this.translateEvent(event)),
      });

      const eventResponse = await this.fetcher(`/calendars/${calendarId}/events?${query}`, {
        method: "POST",
      });
      eventRespData = await this.handleData(eventResponse, `/calendars/${calendarId}/events`);
      eventId = eventRespData.events[0].uid as string;
    } catch (error) {
      this.log.error(error);
      throw error;
    }

    try {
      return {
        ...eventRespData.events[0],
        uid: eventRespData.events[0].uid as string,
        id: eventRespData.events[0].uid as string,
        type: "zoho_calendar",
        password: "",
        url: "",
        additionalInfo: {},
      };
    } catch (error) {
      this.log.error(error);
      await this.deleteEvent(eventId, event, calendarId);
      throw error;
    }
  }

  /**
   * @param uid
   * @param event
   * @returns
   */
  async updateEvent(uid: string, event: CalendarServiceEvent, externalCalendarId?: string) {
    let eventRespData;
    const [mainHostDestinationCalendar] = event.destinationCalendar ?? [];
    const calendarId = externalCalendarId || mainHostDestinationCalendar?.externalId;
    if (!calendarId) {
      this.log.error("no calendar id provided in updateEvent");
      throw new Error("no calendar id provided in updateEvent");
    }
    try {
      // needed to fetch etag
      const existingEventResponse = await this.fetcher(`/calendars/${calendarId}/events/${uid}`);
      const existingEventData = await this.handleData(
        existingEventResponse,
        `/calendars/${calendarId}/events/${uid}`
      );

      const query = stringify({
        eventdata: JSON.stringify({
          ...this.translateEvent(event),
          etag: existingEventData.events[0].etag,
        }),
      });

      const eventResponse = await this.fetcher(`/calendars/${calendarId}/events/${uid}?${query}`, {
        method: "PUT",
      });
      eventRespData = await this.handleData(eventResponse, `/calendars/${calendarId}/events/${uid}`);
    } catch (error) {
      this.log.error(error);
      throw error;
    }

    return {
      ...eventRespData.events[0],
      uid: eventRespData.events[0].uid as string,
      id: eventRespData.events[0].uid as string,
      type: "zoho_calendar",
      password: "",
      url: "",
      additionalInfo: {},
    };
  }

  /**
   * @param uid
   * @param event
   * @returns
   */
  async deleteEvent(uid: string, event: CalendarEvent, externalCalendarId?: string) {
    const [mainHostDestinationCalendar] = event.destinationCalendar ?? [];
    const calendarId = externalCalendarId || mainHostDestinationCalendar?.externalId;
    if (!calendarId) {
      this.log.error("no calendar id provided in deleteEvent");
      throw new Error("no calendar id provided in deleteEvent");
    }
    const endpoint = `/calendars/${calendarId}/events/${uid}`;
    try {
      // needed to fetch etag
      const existingEventResponse = await this.fetcher(endpoint);
      // Already deleted on Zoho's side, which is what was asked for
      if (isGone(existingEventResponse)) return;
      const existingEventData = await this.handleData(existingEventResponse, endpoint);

      const response = await this.fetcher(endpoint, {
        method: "DELETE",
        headers: {
          etag: String(existingEventData.events[0].etag),
        },
      });
      if (isGone(response)) return;
      await this.handleData(response, endpoint);
    } catch (error) {
      this.log.error(error);
      throw error;
    }
  }

  private async getBusyData(from: number, to: number, userEmail: string): Promise<EventBusyDate[]> {
    const query = stringify({
      sdate: dayjs.utc(from).format(ZOHO_FREEBUSY_FORMAT),
      edate: dayjs.utc(to).format(ZOHO_FREEBUSY_FORMAT),
      ftype: "eventbased",
      uemail: userEmail,
    });

    const response = await this.fetcher(`/calendars/freebusy?${query}`, {
      method: "GET",
    });

    const data = await this.handleData(response, "/calendars/freebusy");

    if (data.fb_not_enabled || data.NODATA) return [];
    if (!Array.isArray(data.freebusy)) throw zohoError("Unreadable Zoho free/busy response");

    return (data.freebusy as FreeBusy[])
      .filter((freebusy) => freebusy.fbtype === "busy")
      .map((freebusy) => {
        const { startTime, endTime } = freebusy;
        const start = isZohoDateOnly(startTime)
          ? parseZohoDate(startTime, "UTC")
          : parseZohoDateTime(startTime, "UTC");
        let end = isZohoDateOnly(endTime) ? parseZohoDate(endTime, "UTC") : parseZohoDateTime(endTime, "UTC");
        if (!start || !end) throw zohoError("Unreadable Zoho free/busy time");
        if (isZohoDateOnly(endTime) && end <= start) end = parseZohoDate(endTime, "UTC", 1) as Date;
        return { start: start.toISOString(), end: end.toISOString() };
      });
  }

  private async getEvents(range: { start: string; end: string }, calendarId: string): Promise<ZohoEvent[]> {
    const query = stringify({
      range: JSON.stringify(range),
      byinstance: "true",
    });
    const response = await this.fetcher(`/calendars/${calendarId}/events?${query}`);
    const data = await this.handleData(response, `/calendars/${calendarId}/events`);
    if (!Array.isArray(data.events)) throw zohoError("Unreadable Zoho events response");
    return data.events;
  }

  private doesEventBlockTime(event: ZohoEvent, userEmail: string) {
    // Zoho answers an empty range with a placeholder entry instead of an empty list
    if (!event.dateandtime && /no events/i.test(event.message ?? "")) return false;
    if (Number(event.transparency) === 1) return false;
    if (["deleted", "cancelled"].includes(event.estatus?.toLowerCase() ?? "")) return false;
    const self = event.attendees?.find(
      (attendee) => attendee.email?.toLowerCase() === userEmail.toLowerCase()
    );
    return self?.status?.toUpperCase() !== "DECLINED";
  }

  private async toBusyTime(
    event: ZohoEvent,
    getCalendarTimeZone: () => Promise<string | undefined>
  ): Promise<{ start: string; end: string }> {
    const startValue = event.dateandtime?.start || event.start;
    const endValue = event.dateandtime?.end || event.end;
    let timeZone = event.dateandtime?.timezone;
    const duration = Number(event.duration) > 0 ? Number(event.duration) : null;
    let start: Date | null = null;
    let end: Date | null = null;

    if (startValue && isZohoDateOnly(startValue)) {
      timeZone ||= await getCalendarTimeZone();
      if (timeZone) {
        // Counted in calendar days, because a day is not 24 hours when the clocks change
        start = parseZohoDate(startValue, timeZone);
        end = duration
          ? parseZohoDate(startValue, timeZone, Math.max(1, Math.round(duration / DAY_MS)))
          : // Without a duration the end date counts as part of the event
            parseZohoDate(endValue || startValue, timeZone, 1);
      }
    } else if (startValue) {
      start = parseZohoDateTime(startValue, timeZone);
      if (!start) {
        timeZone ||= await getCalendarTimeZone();
        start = parseZohoDateTime(startValue, timeZone);
      }
      if (endValue) end = parseZohoDateTime(endValue, timeZone);
      // An all-day event given as instants may repeat its start as its end
      if (start && (!end || (event.isallday && end <= start))) {
        const length = duration ?? (event.isallday ? DAY_MS : null);
        end = length ? new Date(start.valueOf() + length) : null;
      }
    }

    if (!start || !end) {
      this.log.error(
        "Unreadable Zoho event",
        safeStringify({ fields: Object.keys(event), dateFields: Object.keys(event.dateandtime ?? {}) })
      );
      throw zohoError("Unreadable Zoho event");
    }
    return { start: start.toISOString(), end: end.toISOString() };
  }

  /** Any failure throws, so that a calendar that cannot be read never counts as free */
  async getAvailability(params: GetAvailabilityParams): Promise<EventBusyDate[]> {
    const { dateFrom, dateTo, selectedCalendars } = params;
    const zohoCalendars = selectedCalendars.filter((e) => e.integration === this.integrationName);
    if (zohoCalendars.length === 0) return [];

    const candidates = zohoCalendars.filter((e) => !e.credentialId || e.credentialId === this.credentialId);
    if (candidates.length === 0) return [];

    // Every calendar this account can see, including ones shared with it that it does not own
    const calendars = await this.fetchCalendars("/calendars");
    const listed = new Set(calendars.map((e) => e.uid));
    const calendarIds = new Set<string>();
    for (const { externalId, credentialId } of candidates) {
      if (listed.has(externalId)) calendarIds.add(externalId);
      // Its events are unknown, so it cannot be treated as free
      else if (credentialId) throw zohoError("A selected Zoho calendar is not in this account");
      else
        this.log.warn(
          "A selected calendar is not in this account",
          safeStringify({ credentialId: this.credentialId })
        );
    }
    if (calendarIds.size === 0) return [];

    const rangeEnd = new Date(dateTo).valueOf();
    let chunkStart = new Date(dateFrom).valueOf();
    if (Number.isNaN(chunkStart) || Number.isNaN(rangeEnd)) throw zohoError("Invalid availability range");

    const userInfo = await this.getUserInfo();
    if (!userInfo.Email) throw zohoError("Zoho user info has no email");

    const getCalendarTimeZone = async (calendarId: string) =>
      calendars.find((calendar) => calendar.uid === calendarId)?.timezone;

    const busyTimes: EventBusyDate[] = [];
    while (chunkStart < rangeEnd) {
      const chunkEnd = Math.min(chunkStart + CHUNK_MS, rangeEnd);
      const range = {
        start: dayjs.utc(chunkStart - DAY_MS).format(ZOHO_DATE_FORMAT),
        end: dayjs.utc(chunkEnd + DAY_MS).format(ZOHO_DATE_FORMAT),
      };

      const [freeBusy, ...eventBusy] = await Promise.all([
        this.getBusyData(chunkStart - DAY_MS, chunkEnd + DAY_MS, userInfo.Email),
        ...Array.from(calendarIds, async (calendarId) => {
          const events = await this.getEvents(range, calendarId);
          return Promise.all(
            events
              .filter((event) => this.doesEventBlockTime(event, userInfo.Email))
              .map((event) => this.toBusyTime(event, () => getCalendarTimeZone(calendarId)))
          );
        }),
      ]);
      busyTimes.push(...freeBusy, ...eventBusy.flat());
      chunkStart = chunkEnd;
    }

    // The padding makes neighbouring chunks overlap, and free/busy repeats what the events list returns
    return Array.from(new Map(busyTimes.map((busy) => [`${busy.start}/${busy.end}`, busy])).values());
  }

  private async fetchCalendars(endpoint: string): Promise<ZohoCalendarListResp["calendars"]> {
    const response = await this.fetcher(endpoint);
    const data = await this.handleData(response, endpoint);
    if (!Array.isArray(data.calendars)) throw zohoError("Unreadable Zoho calendar list");
    return data.calendars;
  }

  async listCalendars(): Promise<IntegrationCalendar[]> {
    try {
      const [calendars, userInfo] = await Promise.all([
        this.fetchCalendars("/calendars"),
        this.getUserInfo(),
      ]);
      const toCalendar = (cal: ZohoCalendarListResp["calendars"][number], owned: boolean) => ({
        externalId: cal.uid ?? "No Id",
        integration: this.integrationName,
        name: cal.name || "No calendar name",
        primary: owned && cal.isdefault,
        // Shared calendars can be checked for conflicts, but bookings are only written to the account's own
        readOnly: !owned,
        email: userInfo.Email ?? "",
      });
      const result: IntegrationCalendar[] = calendars.map((cal) =>
        toCalendar(cal, cal.privilege === "owner")
      );

      if (result.some((cal) => !!cal.primary)) {
        return result;
      }

      // No primary calendar found, get primary calendar directly
      const own = (await this.fetchCalendars("/calendars?category=own")).map((cal) => toCalendar(cal, true));
      const ownIds = new Set(own.map((cal) => cal.externalId));
      return [...own, ...result.filter((cal) => !ownIds.has(cal.externalId))];
    } catch (err) {
      this.log.error("There was an error contacting zoho calendar service: ", err);
      throw err;
    }
  }

  // Bodies hold event and account data, so only the status and endpoint are ever logged or thrown
  private async handleData(response: Response, endpoint: string) {
    const data = await response.json().catch(() => null);
    const path = endpoint.split("?")[0];
    this.log.debug("zoho response", safeStringify({ status: response.status, endpoint: path }));
    if (!response.ok || !data) {
      throw zohoError(`Zoho request to ${path} failed with status ${response.status}`);
    }
    return data;
  }

  private translateEvent = (event: CalendarServiceEvent) => {
    const zohoEvent = {
      title: event.title,
      description: event.calendarDescription,
      dateandtime: {
        start: dayjs.utc(event.startTime).format(ZOHO_DATE_FORMAT),
        end: dayjs.utc(event.endTime).format(ZOHO_DATE_FORMAT),
        timezone: event.organizer.timeZone,
      },
      attendees: event.attendees.map((attendee) => ({ email: attendee.email })),
      isprivate: event.hideCalendarEventDetails ?? false,
      reminders: [
        {
          minutes: "-15",
          action: "popup",
        },
      ],
      location: event.location
        ? getLocation({
            videoCallData: event.videoCallData,
            additionalInformation: event.additionalInformation,
            location: event.location,
            uid: event.uid,
          })
        : undefined,
    };

    return zohoEvent;
  };
}

/**
 * Factory function that creates a Zoho Calendar service instance.
 * This is exported instead of the class to prevent internal types
 * from leaking into the emitted .d.ts file.
 */
export default function BuildCalendarService(credential: CredentialPayload): Calendar {
  return new ZohoCalendarService(credential);
}
