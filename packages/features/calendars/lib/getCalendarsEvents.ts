import process from "node:process";
import { getCalendar } from "@calcom/app-store/_utils/getCalendar";
import { symmetricDecrypt } from "@calcom/lib/crypto";
import { decryptSecret } from "@calcom/lib/crypto/keyring";
import { isDelegationCredential } from "@calcom/lib/delegationCredential";
import { ErrorCode } from "@calcom/lib/errorCodes";
import { ErrorWithCode } from "@calcom/lib/errors";
import logger from "@calcom/lib/logger";
import { getPiiFreeCredential, getPiiFreeSelectedCalendar } from "@calcom/lib/piiFreeData";
import { safeStringify } from "@calcom/lib/safeStringify";
import { performance } from "@calcom/lib/server/perfObserver";
import type { Calendar, CalendarFetchMode, EventBusyDate, SelectedCalendar } from "@calcom/types/Calendar";
import type { CredentialForCalendarService } from "@calcom/types/Credential";
import { normalizeTimezone } from "./timezone-conversion";

const log = logger.getSubLogger({ prefix: ["getCalendarsEvents"] });

const CALENDSO_ENCRYPTION_KEY = process.env.CALENDSO_ENCRYPTION_KEY || "";

// An invalid credential cannot be read. Skipping one that is still checked for conflicts would show its owner as free.
function assertNoBrokenConflictCalendar(
  credentials: CredentialForCalendarService[],
  selectedCalendars: SelectedCalendar[]
) {
  const invalidIds = new Set(
    credentials.filter((credential) => credential.invalid).map((credential) => credential.id)
  );
  const broken = selectedCalendars.find((sc) => sc.credentialId && invalidIds.has(sc.credentialId));
  if (broken) {
    throw new ErrorWithCode(
      ErrorCode.InternalServerError,
      `Calendar credential ${broken.credentialId} is invalid and must be reconnected`
    );
  }

  // A row without a credential id may belong to the broken one. Reconnecting moves such rows to the new credential.
  const brokenTypes = new Set(credentials.filter((c) => c.invalid).map((c) => c.type));
  const unreadable = selectedCalendars.find((sc) => !sc.credentialId && brokenTypes.has(sc.integration));
  if (unreadable) {
    throw new ErrorWithCode(
      ErrorCode.InternalServerError,
      `The ${unreadable.integration} connection is invalid and must be reconnected`
    );
  }
}

// Only these fail on a calendar they cannot see, once the row names their credential
const TYPES_THAT_FAIL_ON_UNSEEN_CALENDARS = ["google_calendar", "zoho_calendar"];

type CalendarReader = { calendar: Calendar; credential: CredentialForCalendarService };

function getReaders(pairs: (readonly [Calendar | null, CredentialForCalendarService])[]): CalendarReader[] {
  return pairs.flatMap(([calendar, credential]) => (calendar ? [{ calendar, credential }] : []));
}

/** A selected calendar that nothing reads would show its owner as free, so it has to fail instead */
function assertSelectedCalendarsHaveReader(
  selectedCalendars: SelectedCalendar[],
  credentials: CredentialForCalendarService[],
  readers: CalendarReader[]
) {
  const loadedTypes = new Set(credentials.map((credential) => credential.type));

  for (const sc of selectedCalendars) {
    // Without any connection of its type the settings page cannot show the row, so blocking bookings
    // would leave its owner nothing to turn off or reconnect
    if (!sc.credentialId && !loadedTypes.has(sc.integration)) {
      log.warn("No connection can read a selected calendar", safeStringify(getPiiFreeSelectedCalendar(sc)));
      continue;
    }

    const isRead = readers.some(({ credential }) => {
      if (credential.type !== sc.integration) return false;
      // A delegated connection replaces the user's own ones and reads their rows
      if (isDelegationCredential({ credentialId: credential.id })) return true;
      if (sc.credentialId) return sc.credentialId === credential.id;
      return filterSelectedCalendarsForCredential([sc], credential).length > 0;
    });
    if (!isRead) {
      throw new ErrorWithCode(
        ErrorCode.InternalServerError,
        `A selected ${sc.integration} calendar has no connection that can read it (credential ${sc.credentialId ?? "unknown"})`
      );
    }
  }
}

function claimUnownedCalendars(selectedCalendars: SelectedCalendar[], credentialId: number) {
  return selectedCalendars.map((sc) => (sc.credentialId ? sc : { ...sc, credentialId }));
}

/** With one account of a type, a row without an owner can only be its own, so it must not skip the row */
function claimIfOnlyReader(
  selectedCalendars: SelectedCalendar[],
  credential: CredentialForCalendarService,
  readers: CalendarReader[]
) {
  const isOnlyReader = readers.filter((r) => r.credential.type === credential.type).length === 1;
  return isOnlyReader ? claimUnownedCalendars(selectedCalendars, credential.id) : selectedCalendars;
}

/**
 * With several accounts of a type, each one ignores an unowned calendar it cannot see, because it may be
 * another's. So each account is asked for it as its own, and at least one of them has to succeed.
 */
async function assertUnownedCalendarsAreRead({
  readers,
  selectedCalendars,
  dateFrom,
  dateTo,
  mode,
}: {
  readers: CalendarReader[];
  selectedCalendars: SelectedCalendar[];
  dateFrom: string;
  dateTo: string;
  mode: CalendarFetchMode;
}) {
  const checks = TYPES_THAT_FAIL_ON_UNSEEN_CALENDARS.flatMap((type) => {
    const sameType = readers.filter((r) => r.credential.type === type);
    if (sameType.length < 2) return [];

    const readerIds = new Set(sameType.map((r) => r.credential.id));
    const rows = selectedCalendars.filter((sc) => sc.integration === type);
    const ownedIds = new Set(
      rows.filter((sc) => sc.credentialId && readerIds.has(sc.credentialId)).map((sc) => sc.externalId)
    );

    return rows
      .filter((sc) => !sc.credentialId && !ownedIds.has(sc.externalId))
      .map(async (row) => {
        const attempts = await Promise.allSettled(
          sameType.map(async ({ calendar, credential }) =>
            calendar.getAvailability({
              dateFrom,
              dateTo,
              selectedCalendars: claimUnownedCalendars([row], credential.id),
              mode,
              fallbackToPrimary: false,
            })
          )
        );
        if (attempts.every((attempt) => attempt.status === "rejected")) {
          throw new ErrorWithCode(
            ErrorCode.InternalServerError,
            `A selected ${type} calendar could not be read by any connected account`
          );
        }
      });
  });
  await Promise.all(checks);
}

// only for Google Calendar for now
export const getCalendarsEventsWithTimezones = async (
  withCredentials: CredentialForCalendarService[],
  dateFrom: string,
  dateTo: string,
  selectedCalendars: SelectedCalendar[]
): Promise<(EventBusyDate & { timeZone: string })[][]> => {
  const googleCredentials = withCredentials.filter((credential) => credential.type === "google_calendar");
  assertNoBrokenConflictCalendar(googleCredentials, selectedCalendars);
  // filter out invalid credentials - these won't work.
  const calendarCredentials = googleCredentials.filter((credential) => !credential.invalid);

  const calendarAndCredentialPairs = await Promise.all(
    calendarCredentials.map(async (credential) => {
      const calendar = await getCalendar(credential, "slots");
      return [calendar, credential] as const;
    })
  );

  const calendars = calendarAndCredentialPairs.map(([calendar]) => calendar);
  const calendarToCredentialMap = new Map(calendarAndCredentialPairs);
  const readers = getReaders(calendarAndCredentialPairs);
  assertSelectedCalendarsHaveReader(
    selectedCalendars.filter((sc) => sc.integration === "google_calendar"),
    calendarCredentials,
    readers
  );

  const results = calendars.map(async (c, i) => {
    /** Filter out nulls */
    if (!c) return [];
    /** We rely on the index so we can match credentials with calendars */
    const { type } = calendarCredentials[i];
    const credential = calendarToCredentialMap.get(c);
    /** We just pass the calendars that matched the credential type,
     * TODO: Migrate credential type or appId
     */
    const passedSelectedCalendars = credential
      ? filterSelectedCalendarsForCredential(selectedCalendars, credential)
      : selectedCalendars
          .filter((sc) => sc.integration === type)
          // Needed to ensure cache keys are consistent
          .sort((a, b) => (a.externalId < b.externalId ? -1 : a.externalId > b.externalId ? 1 : 0));
    const isADelegationCredential = credential && isDelegationCredential({ credentialId: credential.id });
    // We want to fallback to primary calendar when no selectedCalendars are passed
    // Default behaviour for Google Calendar is to use all available calendars, which isn't good default.
    const allowFallbackToPrimary = isADelegationCredential;
    if (!passedSelectedCalendars.length) {
      if (!isADelegationCredential) {
        // It was done to fix the secondary calendar connections from always checking the conflicts even if intentional no calendars are selected.
        // https://github.com/calcom/cal.diy/issues/8929
        log.error(
          `No selected calendars for non DWD credential: Skipping getAvailability call for credential ${credential?.id}`
        );
        return [];
      }
      // For delegation credential, we should allow getAvailability even without any selected calendars. It ensures that enabling Delegation Credential at Organization level always ensure one selected calendar for conflicts checking, without requiring any manual action from organization members
      // This is also, similar to how Google Calendar connect flow(through /googlecalendar/api/callback) sets the primary calendar as the selected calendar automatically.
      log.info("Allowing getAvailability even without any selected calendars for Delegation Credential");
    }
    /** We extract external Ids so we don't cache too much */
    const eventBusyDates =
      (await c.getAvailabilityWithTimeZones?.({
        dateFrom,
        dateTo,
        selectedCalendars: credential
          ? claimIfOnlyReader(passedSelectedCalendars, credential, readers)
          : passedSelectedCalendars,
        mode: "slots",
        fallbackToPrimary: allowFallbackToPrimary,
      })) || [];

    return eventBusyDates.map((event) => ({
      ...event,
      timeZone: normalizeTimezone(event.timeZone),
    }));
  });
  const [awaitedResults] = await Promise.all([
    Promise.all(results),
    assertUnownedCalendarsAreRead({ readers, selectedCalendars, dateFrom, dateTo, mode: "slots" }),
  ]);
  return awaitedResults;
};

const getCalendarsEvents = async (
  withCredentials: CredentialForCalendarService[],
  dateFrom: string,
  dateTo: string,
  selectedCalendars: SelectedCalendar[],
  mode: CalendarFetchMode
): Promise<EventBusyDate[][]> => {
  const allCalendarCredentials = withCredentials.filter((credential) =>
    credential.type.endsWith("_calendar")
  );
  assertNoBrokenConflictCalendar(allCalendarCredentials, selectedCalendars);
  // filter out invalid credentials - these won't work.
  const calendarCredentials = allCalendarCredentials.filter((credential) => !credential.invalid);

  const calendarAndCredentialPairs = await Promise.all(
    calendarCredentials.map(async (credential) => {
      let key: typeof credential.key;
      try {
        if (credential.encryptedKey) {
          key = JSON.parse(
            decryptSecret({
              envelope: JSON.parse(credential.encryptedKey),
              aad: { type: credential.type },
            })
          );
        } else {
          key = credential.key;
        }
      } catch {
        log.warn("Failed to decrypt credential key, falling back to legacy key", {
          credentialId: credential.id,
        });
        key = credential.key;
      }

      const calendar = await getCalendar(
        {
          ...credential,
          // use encrypted secret to get unencrypted calendar creds
          key,
        },
        mode
      );
      return [calendar, credential] as const;
    })
  );

  const calendars = calendarAndCredentialPairs.map(([calendar]) => calendar);
  const calendarToCredentialMap = new Map(calendarAndCredentialPairs);
  const readers = getReaders(calendarAndCredentialPairs);
  assertSelectedCalendarsHaveReader(selectedCalendars, calendarCredentials, readers);
  performance.mark("getBusyCalendarTimesStart");
  const results = calendars.map(async (calendarService, i) => {
    /** Filter out nulls */
    if (!calendarService) return [];
    /** We rely on the index so we can match credentials with calendars */
    const { type, appId } = calendarCredentials[i];
    const credential = calendarToCredentialMap.get(calendarService);
    /** We just pass the calendars that matched the credential type,
     * TODO: Migrate credential type or appId
     */
    // Important to have them unique so that
    const passedSelectedCalendars = credential
      ? filterSelectedCalendarsForCredential(selectedCalendars, credential)
      : selectedCalendars
          .filter((sc) => sc.integration === type)
          // Needed to ensure cache keys are consistent
          .sort((a, b) => (a.externalId < b.externalId ? -1 : a.externalId > b.externalId ? 1 : 0));
    const isADelegationCredential = credential && isDelegationCredential({ credentialId: credential.id });
    // We want to fallback to primary calendar when no selectedCalendars are passed
    // Default behaviour for Google Calendar is to use all available calendars, which isn't good default.
    const allowFallbackToPrimary = isADelegationCredential;
    if (!passedSelectedCalendars.length) {
      if (!isADelegationCredential) {
        // It was done to fix the secondary calendar connections from always checking the conflicts even if intentional no calendars are selected.
        // https://github.com/calcom/cal.diy/issues/8929
        log.error(
          `No selected calendars for non DWD credential: Skipping getAvailability call for credential ${credential?.id}`
        );
        return [];
      }
      // For delegation credential, we should allow getAvailability even without any selected calendars. It ensures that enabling Delegation Credential at Organization level always ensure one selected calendar for conflicts checking, without requiring any manual action from organization members
      // This is also, similar to how Google Calendar connect flow(through /googlecalendar/api/callback) sets the primary calendar as the selected calendar automatically.
      log.info("Allowing getAvailability even without any selected calendars for Delegation Credential");
    }
    /** We extract external Ids so we don't cache too much */

    const selectedCalendarIds = passedSelectedCalendars.map((sc) => sc.externalId);
    /** If we don't then we actually fetch external calendars (which can be very slow) */
    performance.mark("eventBusyDatesStart");
    log.debug(
      `Getting availability for`,
      safeStringify({
        calendarService: calendarService.constructor.name,
        selectedCalendars: passedSelectedCalendars.map(getPiiFreeSelectedCalendar),
      })
    );
    const availabilityParams = {
      dateFrom,
      dateTo,
      selectedCalendars: credential
        ? claimIfOnlyReader(passedSelectedCalendars, credential, readers)
        : passedSelectedCalendars,
      mode,
      fallbackToPrimary: allowFallbackToPrimary,
    };
    // "overlay" mode is only used when the calendar owner looks at their own calendars, so titles can be included.
    // Titles are a nice-to-have, losing them must never cost the owner their busy times.
    const eventBusyDates =
      mode === "overlay" && calendarService.getAvailabilityWithTitles
        ? await calendarService.getAvailabilityWithTitles(availabilityParams).catch((error) => {
            log.warn(
              "getAvailabilityWithTitles failed, falling back to getAvailability",
              // The error's request config can carry tokens and addresses
              safeStringify({ credentialId: credential?.id, message: error?.message })
            );
            return calendarService.getAvailability(availabilityParams);
          })
        : await calendarService.getAvailability(availabilityParams);
    performance.mark("eventBusyDatesEnd");
    performance.measure(
      `[getAvailability for ${selectedCalendarIds.join(", ")}][$1]'`,
      "eventBusyDatesStart",
      "eventBusyDatesEnd"
    );

    return eventBusyDates.map((a) => ({
      ...a,
      source: `${appId}`,
    }));
  });
  const [awaitedResults] = await Promise.all([
    Promise.all(results),
    assertUnownedCalendarsAreRead({ readers, selectedCalendars, dateFrom, dateTo, mode }),
  ]);
  performance.mark("getBusyCalendarTimesEnd");
  performance.measure(
    `getBusyCalendarTimes took $1 for creds ${calendarCredentials.map((cred) => cred.id)}`,
    "getBusyCalendarTimesStart",
    "getBusyCalendarTimesEnd"
  );
  log.debug(
    "Result",
    safeStringify({
      calendarCredentials: calendarCredentials.map(getPiiFreeCredential),
      selectedCalendars: selectedCalendars.map(getPiiFreeSelectedCalendar),
      eventCounts: awaitedResults.map((events) => events.length),
    })
  );
  return awaitedResults;
};

export default getCalendarsEvents;

/**
 * Extract server URL from CalDAV calendar externalId
 */
function getServerUrlFromCalendarExternalId(externalId: string): string | null {
  try {
    const url = new URL(externalId);
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

/**
 * Extract server URL from CalDAV credential
 */
function getServerUrlFromCredential(credential: CredentialForCalendarService): string | null {
  try {
    if (credential.type !== "caldav_calendar") {
      return null;
    }

    const decryptedData = JSON.parse(symmetricDecrypt(credential.key as string, CALENDSO_ENCRYPTION_KEY));

    if (!decryptedData.url) {
      return null;
    }

    const url = new URL(decryptedData.url);
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

/**
 * Filter selected calendars for the specific credential, handling CalDAV server URL matching
 */
export function filterSelectedCalendarsForCredential(
  selectedCalendars: SelectedCalendar[],
  credential: CredentialForCalendarService
): SelectedCalendar[] {
  const { type } = credential;

  // For all other calendar types, use the existing logic
  if (type !== "caldav_calendar") {
    return selectedCalendars.filter((sc) => sc.integration === type);
  }

  const credentialServerUrl = getServerUrlFromCredential(credential);

  if (!credentialServerUrl) {
    log.warn("Could not extract server URL from CalDAV credential", {
      credentialId: credential.id,
    });
  }

  return selectedCalendars.filter((sc) => {
    if (sc.integration !== type) return false;
    // Two accounts can be on one server, so the host only decides for rows that name no owner
    if (sc.credentialId) return sc.credentialId === credential.id;
    return !!credentialServerUrl && credentialServerUrl === getServerUrlFromCalendarExternalId(sc.externalId);
  });
}
