import "@calcom/testing/lib/__mocks__/prisma";

import { symmetricDecrypt } from "@calcom/lib/crypto";
import { readCredentialKey } from "@calcom/lib/crypto/credentialKey";
import logger from "@calcom/lib/logger";
import type { SelectedCalendar } from "@calcom/prisma/client";
import type { EventBusyDate } from "@calcom/types/Calendar";
import type { CredentialForCalendarService, CredentialPayload } from "@calcom/types/Credential";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import getCalendarsEvents, {
  filterSelectedCalendarsForCredential,
  getCalendarsEventsWithTimezones,
} from "./getCalendarsEvents";

vi.mock("@calcom/lib/crypto", () => ({
  symmetricDecrypt: vi.fn(),
}));

const mockedSymmetricDecrypt = vi.mocked(symmetricDecrypt);

const mockGoogleGetAvailability = vi.fn().mockResolvedValue([]);
const mockGoogleGetAvailabilityWithTimeZones = vi.fn().mockResolvedValue([]);
const mockGoogleGetAvailabilityWithTitles = vi.fn().mockResolvedValue([]);
const mockOfficeGetAvailability = vi.fn().mockResolvedValue([]);
const mockOfficeGetAvailabilityWithTimeZones = vi.fn().mockResolvedValue([]);
const googleServiceFactory = vi.hoisted(() => vi.fn());

vi.mock("@calcom/app-store/calendar.services.generated", () => {
  return {
    CalendarServiceMap: {
      googlecalendar: Promise.resolve({
        default: (credential: { id: number }) => {
          googleServiceFactory(credential);
          return {
            getCredentialId: () => credential.id,
            createEvent: vi.fn().mockResolvedValue({}),
            updateEvent: vi.fn().mockResolvedValue({}),
            deleteEvent: vi.fn().mockResolvedValue({}),
            getAvailability: mockGoogleGetAvailability,
            getAvailabilityWithTimeZones: mockGoogleGetAvailabilityWithTimeZones,
            getAvailabilityWithTitles: mockGoogleGetAvailabilityWithTitles,
            listCalendars: vi.fn().mockResolvedValue([]),
          };
        },
      }),
      office365calendar: Promise.resolve({
        default: (credential: { id: number }) => ({
          getCredentialId: () => credential.id,
          createEvent: vi.fn().mockResolvedValue({}),
          updateEvent: vi.fn().mockResolvedValue({}),
          deleteEvent: vi.fn().mockResolvedValue({}),
          getAvailability: mockOfficeGetAvailability,
          getAvailabilityWithTimeZones: mockOfficeGetAvailabilityWithTimeZones,
          listCalendars: vi.fn().mockResolvedValue([]),
        }),
      }),
    },
  };
});

function buildDelegationCredential(credential: CredentialPayload): CredentialForCalendarService {
  return {
    ...credential,
    id: -1,
    delegatedTo: {
      serviceAccountKey: {
        client_email: "client_email",
        tenant_id: "tenant_id",
        client_id: "client_id",
        private_key: "private_key",
      },
    },
  };
}

function buildRegularCredential(credential: CredentialPayload): CredentialForCalendarService {
  return {
    ...credential,
    delegatedTo: null,
    delegatedToId: null,
  };
}

function buildSelectedCalendar(credential: {
  credentialId: number | null;
  externalId: string;
  integration: string;
  userId: number;
  id: string;
}): SelectedCalendar {
  return {
    googleChannelId: null,
    googleChannelKind: null,
    googleChannelResourceId: null,
    eventTypeId: null,
    googleChannelResourceUri: null,
    googleChannelExpiration: null,
    delegationCredentialId: null,
    error: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastErrorAt: null,
    watchAttempts: 0,
    unwatchAttempts: 0,
    maxAttempts: 3,
    channelId: null,
    channelKind: null,
    channelResourceId: null,
    channelResourceUri: null,
    channelExpiration: null,
    syncSubscribedAt: null,
    syncSubscribedErrorAt: null,
    syncSubscribedErrorCount: 0,
    syncToken: null,
    syncedAt: null,
    syncErrorAt: null,
    syncErrorCount: 0,
    ...credential,
  };
}

describe("getCalendarsEvents", () => {
  let credential: CredentialPayload;

  beforeEach(() => {
    vi.spyOn(logger.constructor.prototype, "debug");

    credential = {
      id: 303,
      type: "google_calendar",
      key: {
        scope: "example scope",
        token_type: "Bearer",
        expiry_date: Date.now() + 84000,
        access_token: "access token",
        refresh_token: "refresh token",
      },
      userId: 808,
      teamId: null,
      user: {
        email: "test@example.com",
      },
      appId: "exampleApp",
      invalid: false,
      delegationCredentialId: null,
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("Regular Credentials", () => {
    it("hands over the stored row, so a newer key wins over a stale encryptedKey", async () => {
      const encryptedKey = JSON.stringify({ ring: "CREDENTIALS", kid: "K1", ciphertext: "stale" });

      await getCalendarsEvents(
        [buildRegularCredential({ ...credential, encryptedKey })],
        "2010-12-01",
        "2010-12-02",
        [],
        "slots"
      );

      const [received] = googleServiceFactory.mock.lastCall ?? [];
      expect(received).toMatchObject({ key: credential.key, encryptedKey });
      expect(readCredentialKey(received)).toEqual(credential.key);
    });

    it("should return empty array if no calendar credentials", async () => {
      const result = await getCalendarsEvents(
        [
          buildRegularCredential({
            ...credential,
            type: "totally_unrelated",
          }),
        ],
        "2010-12-01",
        "2010-12-02",
        [],
        "slots"
      );

      expect(result).toEqual([]);
    });

    it("should return unknown calendars as empty", async () => {
      const result = await getCalendarsEvents(
        [
          buildRegularCredential({
            ...credential,
            type: "unknown_calendar",
          }),
        ],
        "2010-12-01",
        "2010-12-02",
        [],
        "slots"
      );

      expect(result).toEqual([[]]);
    });

    it("should return unmatched calendars as empty", async () => {
      const selectedCalendar: SelectedCalendar = buildSelectedCalendar({
        credentialId: null,
        externalId: "externalId",
        integration: "office365_calendar",
        userId: 200,
        id: "id",
      });
      const result = await getCalendarsEvents(
        [
          buildRegularCredential({
            ...credential,
            type: "google_calendar",
          }),
        ],
        "2010-12-01",
        "2010-12-02",
        [selectedCalendar],
        "slots"
      );

      expect(result).toEqual([[]]);
    });

    it("should return availability from selected calendar", async () => {
      const availability: EventBusyDate[] = [
        {
          start: new Date(2010, 11, 2),
          end: new Date(2010, 11, 3),
        },
        {
          start: new Date(2010, 11, 2, 4),
          end: new Date(2010, 11, 2, 16),
        },
      ];

      mockGoogleGetAvailability.mockResolvedValueOnce(availability);

      const selectedCalendar: SelectedCalendar = buildSelectedCalendar({
        credentialId: 303,
        externalId: "externalId",
        integration: "google_calendar",
        userId: 200,
        id: "id",
      });
      const result = await getCalendarsEvents(
        [
          buildRegularCredential({
            ...credential,
            type: "google_calendar",
          }),
        ],
        "2010-12-01",
        "2010-12-04",
        [selectedCalendar],
        "slots"
      );

      expect(mockGoogleGetAvailability).toHaveBeenCalledWith({
        dateFrom: "2010-12-01",
        dateTo: "2010-12-04",
        selectedCalendars: [selectedCalendar],
        mode: "slots",
        fallbackToPrimary: false,
      });
      expect(result).toEqual([
        availability.map((av) => ({
          ...av,
          source: "exampleApp",
        })),
      ]);
    });

    it("should return availability from multiple calendars", async () => {
      const googleAvailability: EventBusyDate[] = [
        {
          start: new Date(2010, 11, 2),
          end: new Date(2010, 11, 3),
        },
      ];
      const officeAvailability: EventBusyDate[] = [
        {
          start: new Date(2010, 11, 2, 4),
          end: new Date(2010, 11, 2, 16),
        },
      ];

      mockGoogleGetAvailability.mockResolvedValueOnce(googleAvailability);
      mockOfficeGetAvailability.mockResolvedValueOnce(officeAvailability);

      const selectedGoogleCalendar: SelectedCalendar = buildSelectedCalendar({
        credentialId: 303,
        externalId: "externalId",
        integration: "google_calendar",
        userId: 200,
        id: "id",
      });
      const selectedOfficeCalendar: SelectedCalendar = buildSelectedCalendar({
        credentialId: 303,
        externalId: "externalId",
        integration: "office365_calendar",
        userId: 200,
        id: "id",
      });
      const result = await getCalendarsEvents(
        [
          buildRegularCredential({
            ...credential,
            type: "google_calendar",
          }),
          buildRegularCredential({
            ...credential,
            type: "office365_calendar",
            key: {
              access_token: "access",
              refresh_token: "refresh",
              expires_in: Date.now() + 86400,
            },
          }),
        ],
        "2010-12-01",
        "2010-12-04",
        [selectedGoogleCalendar, selectedOfficeCalendar],
        "slots"
      );

      expect(mockGoogleGetAvailability).toHaveBeenCalledWith({
        dateFrom: "2010-12-01",
        dateTo: "2010-12-04",
        selectedCalendars: [selectedGoogleCalendar],
        mode: "slots",
        fallbackToPrimary: false,
      });
      expect(mockOfficeGetAvailability).toHaveBeenCalledWith({
        dateFrom: "2010-12-01",
        dateTo: "2010-12-04",
        selectedCalendars: [selectedOfficeCalendar],
        mode: "slots",
        fallbackToPrimary: false,
      });
      expect(result).toEqual([
        googleAvailability.map((av) => ({
          ...av,
          source: "exampleApp",
        })),
        officeAvailability.map((av) => ({
          ...av,
          source: "exampleApp",
        })),
      ]);
    });

    it("should not call getAvailability if selectedCalendars is empty", async () => {
      mockGoogleGetAvailability.mockClear();

      const result = await getCalendarsEvents(
        [buildRegularCredential(credential)],
        "2010-12-01",
        "2010-12-02",
        [],
        "slots"
      );

      expect(mockGoogleGetAvailability).not.toHaveBeenCalled();
      expect(result).toEqual([[]]);
    });
  });

  describe("Event titles", () => {
    const busyTimes: EventBusyDate[] = [{ start: new Date(2010, 11, 2, 4), end: new Date(2010, 11, 2, 16) }];
    const busyTimesWithTitles: EventBusyDate[] = [{ ...busyTimes[0], title: "Dentist" }];
    let selectedGoogleCalendar: SelectedCalendar;

    beforeEach(() => {
      mockGoogleGetAvailability.mockClear();
      mockGoogleGetAvailabilityWithTitles.mockClear();
      mockOfficeGetAvailability.mockClear();
      selectedGoogleCalendar = buildSelectedCalendar({
        credentialId: 303,
        externalId: "externalId",
        integration: "google_calendar",
        userId: 200,
        id: "id",
      });
    });

    it("should include event titles in overlay mode", async () => {
      mockGoogleGetAvailabilityWithTitles.mockResolvedValueOnce(busyTimesWithTitles);

      const result = await getCalendarsEvents(
        [buildRegularCredential(credential)],
        "2010-12-01",
        "2010-12-04",
        [selectedGoogleCalendar],
        "overlay"
      );

      expect(mockGoogleGetAvailabilityWithTitles).toHaveBeenCalledWith({
        dateFrom: "2010-12-01",
        dateTo: "2010-12-04",
        selectedCalendars: [selectedGoogleCalendar],
        mode: "overlay",
        fallbackToPrimary: false,
      });
      expect(mockGoogleGetAvailability).not.toHaveBeenCalled();
      expect(result).toEqual([[{ ...busyTimesWithTitles[0], source: "exampleApp" }]]);
    });

    it("should never fetch event titles outside of overlay mode", async () => {
      mockGoogleGetAvailability.mockResolvedValue(busyTimes);

      for (const mode of ["slots", "booking", "none"] as const) {
        const result = await getCalendarsEvents(
          [buildRegularCredential(credential)],
          "2010-12-01",
          "2010-12-04",
          [selectedGoogleCalendar],
          mode
        );
        expect(result).toEqual([[{ ...busyTimes[0], source: "exampleApp" }]]);
      }

      expect(mockGoogleGetAvailabilityWithTitles).not.toHaveBeenCalled();
      mockGoogleGetAvailability.mockResolvedValue([]);
    });

    it("should use getAvailability in overlay mode for calendars that can't provide titles", async () => {
      mockOfficeGetAvailability.mockResolvedValueOnce(busyTimes);
      const selectedOfficeCalendar = buildSelectedCalendar({
        credentialId: 303,
        externalId: "externalId",
        integration: "office365_calendar",
        userId: 200,
        id: "id",
      });

      const result = await getCalendarsEvents(
        [buildRegularCredential({ ...credential, type: "office365_calendar" })],
        "2010-12-01",
        "2010-12-04",
        [selectedOfficeCalendar],
        "overlay"
      );

      expect(mockOfficeGetAvailability).toHaveBeenCalledTimes(1);
      expect(result).toEqual([[{ ...busyTimes[0], source: "exampleApp" }]]);
    });

    it("should fall back to getAvailability when fetching event titles fails", async () => {
      mockGoogleGetAvailabilityWithTitles.mockRejectedValueOnce(new Error("Not Found"));
      mockGoogleGetAvailability.mockResolvedValueOnce(busyTimes);

      const result = await getCalendarsEvents(
        [buildRegularCredential(credential)],
        "2010-12-01",
        "2010-12-04",
        [selectedGoogleCalendar],
        "overlay"
      );

      expect(mockGoogleGetAvailability).toHaveBeenCalledTimes(1);
      expect(result).toEqual([[{ ...busyTimes[0], source: "exampleApp" }]]);
    });
  });

  describe("Delegation Credentials", () => {
    it("should allow getAvailability call even without any selected calendars with allowFallbackToPrimary=true", async () => {
      const startDate = "2010-12-01";
      const endDate = "2010-12-02";
      const delegationCredential: CredentialForCalendarService = buildDelegationCredential(credential);
      const credentials = [delegationCredential];
      mockGoogleGetAvailability.mockResolvedValueOnce([]);

      const result = await getCalendarsEvents(credentials, startDate, endDate, [], "slots");

      expect(mockGoogleGetAvailability).toHaveBeenCalledWith({
        dateFrom: startDate,
        dateTo: endDate,
        selectedCalendars: [],
        mode: "slots",
        fallbackToPrimary: true,
      });
      expect(result).toEqual([[]]);
    });
  });
});

describe("getCalendarsEventsWithTimezones", () => {
  let credential: CredentialPayload;

  beforeEach(() => {
    vi.spyOn(logger.constructor.prototype, "debug");

    credential = {
      id: 303,
      type: "google_calendar",
      key: {
        scope: "example scope",
        token_type: "Bearer",
        expiry_date: Date.now() + 84000,
        access_token: "access token",
        refresh_token: "refresh token",
      },
      userId: 808,
      teamId: null,
      user: {
        email: "test@example.com",
      },
      appId: "exampleApp",
      invalid: false,
      delegationCredentialId: null,
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("Regular Credentials", () => {
    it("should return empty array if no calendar credentials", async () => {
      const result = await getCalendarsEventsWithTimezones(
        [
          buildRegularCredential({
            ...credential,
            type: "totally_unrelated",
          }),
        ],
        "2010-12-01",
        "2010-12-02",
        []
      );

      expect(result).toEqual([]);
    });

    it("should return unknown calendars as empty", async () => {
      const result = await getCalendarsEventsWithTimezones(
        [
          buildRegularCredential({
            ...credential,
            type: "unknown_calendar",
          }),
        ],
        "2010-12-01",
        "2010-12-02",
        []
      );

      expect(result).toEqual([]);
    });

    it("should return unmatched calendars as empty", async () => {
      const selectedCalendar: SelectedCalendar = buildSelectedCalendar({
        credentialId: null,
        externalId: "externalId",
        integration: "office365_calendar",
        userId: 200,
        id: "id",
      });
      const result = await getCalendarsEventsWithTimezones(
        [
          buildRegularCredential({
            ...credential,
            type: "google_calendar",
          }),
        ],
        "2010-12-01",
        "2010-12-02",
        [selectedCalendar]
      );

      expect(result).toEqual([[]]);
    });

    it("should return availability from selected calendar", async () => {
      const availability = [
        {
          start: new Date(2010, 11, 2),
          end: new Date(2010, 11, 3),
          timeZone: "America/New_York",
        },
        {
          start: new Date(2010, 11, 2, 4),
          end: new Date(2010, 11, 2, 16),
          timeZone: "America/New_York",
        },
      ];

      mockGoogleGetAvailabilityWithTimeZones.mockResolvedValueOnce(availability);

      const selectedCalendar: SelectedCalendar = buildSelectedCalendar({
        credentialId: 303,
        externalId: "externalId",
        integration: "google_calendar",
        userId: 200,
        id: "id",
      });
      const result = await getCalendarsEventsWithTimezones(
        [
          buildRegularCredential({
            ...credential,
            type: "google_calendar",
          }),
        ],
        "2010-12-01",
        "2010-12-04",
        [selectedCalendar]
      );

      expect(mockGoogleGetAvailabilityWithTimeZones).toHaveBeenCalledWith({
        dateFrom: "2010-12-01",
        dateTo: "2010-12-04",
        selectedCalendars: [selectedCalendar],
        mode: "slots",
        fallbackToPrimary: false,
      });
      expect(result).toEqual([
        availability.map((av) => ({
          ...av,
        })),
      ]);
    });

    it("should not call getAvailabilityWithTimezones if selectedCalendars is empty", async () => {
      mockGoogleGetAvailabilityWithTimeZones.mockClear();

      const result = await getCalendarsEventsWithTimezones(
        [buildRegularCredential(credential)],
        "2010-12-01",
        "2010-12-02",
        []
      );

      expect(mockGoogleGetAvailabilityWithTimeZones).not.toHaveBeenCalled();
      expect(result).toEqual([[]]);
    });
  });

  describe("Delegation Credentials", () => {
    it("should allow getAvailabilityWithTimezones call even without any selected calendars with allowFallbackToPrimary=true", async () => {
      const startDate = "2010-12-01";
      const endDate = "2010-12-02";
      const delegationCredential: CredentialForCalendarService = buildDelegationCredential(credential);
      const credentials = [delegationCredential];
      mockGoogleGetAvailabilityWithTimeZones.mockResolvedValueOnce([]);

      const result = await getCalendarsEventsWithTimezones(credentials, startDate, endDate, []);

      expect(mockGoogleGetAvailabilityWithTimeZones).toHaveBeenCalledWith({
        dateFrom: startDate,
        dateTo: endDate,
        selectedCalendars: [],
        mode: "slots",
        fallbackToPrimary: true,
      });
      expect(result).toEqual([[]]);
    });
  });

  describe("Invalid timezone handling", () => {
    it("should convert GMT-05:00 offset format to Etc/GMT+5", async () => {
      const availability = [
        {
          start: new Date(2010, 11, 2),
          end: new Date(2010, 11, 3),
          timeZone: "GMT-05:00",
        },
        {
          start: new Date(2010, 11, 2, 4),
          end: new Date(2010, 11, 2, 16),
          timeZone: "America/New_York",
        },
      ];

      mockGoogleGetAvailabilityWithTimeZones.mockResolvedValueOnce(availability);

      const selectedCalendar: SelectedCalendar = buildSelectedCalendar({
        credentialId: 303,
        externalId: "externalId",
        integration: "google_calendar",
        userId: 200,
        id: "id",
      });
      const result = await getCalendarsEventsWithTimezones(
        [buildRegularCredential(credential)],
        "2010-12-01",
        "2010-12-04",
        [selectedCalendar]
      );

      expect(result).toEqual([
        [
          {
            start: new Date(2010, 11, 2),
            end: new Date(2010, 11, 3),
            timeZone: "Etc/GMT+5",
          },
          {
            start: new Date(2010, 11, 2, 4),
            end: new Date(2010, 11, 2, 16),
            timeZone: "America/New_York",
          },
        ],
      ]);
    });

    it("should convert UTC+08:00 offset format to Etc/GMT-8", async () => {
      const availability = [
        {
          start: new Date(2010, 11, 2),
          end: new Date(2010, 11, 3),
          timeZone: "UTC+08:00",
        },
      ];

      mockGoogleGetAvailabilityWithTimeZones.mockResolvedValueOnce(availability);

      const selectedCalendar: SelectedCalendar = buildSelectedCalendar({
        credentialId: 303,
        externalId: "externalId",
        integration: "google_calendar",
        userId: 200,
        id: "id",
      });
      const result = await getCalendarsEventsWithTimezones(
        [buildRegularCredential(credential)],
        "2010-12-01",
        "2010-12-04",
        [selectedCalendar]
      );

      expect(result).toEqual([
        [
          {
            start: new Date(2010, 11, 2),
            end: new Date(2010, 11, 3),
            timeZone: "Etc/GMT-8",
          },
        ],
      ]);
    });

    it("should fallback to UTC when timezone is undefined", async () => {
      const availability = [
        {
          start: new Date(2010, 11, 2),
          end: new Date(2010, 11, 3),
          timeZone: undefined,
        },
      ];

      mockGoogleGetAvailabilityWithTimeZones.mockResolvedValueOnce(availability);

      const selectedCalendar: SelectedCalendar = buildSelectedCalendar({
        credentialId: 303,
        externalId: "externalId",
        integration: "google_calendar",
        userId: 200,
        id: "id",
      });
      const result = await getCalendarsEventsWithTimezones(
        [buildRegularCredential(credential)],
        "2010-12-01",
        "2010-12-04",
        [selectedCalendar]
      );

      expect(result).toEqual([
        [
          {
            start: new Date(2010, 11, 2),
            end: new Date(2010, 11, 3),
            timeZone: "UTC",
          },
        ],
      ]);
    });

    it("should fallback to UTC for completely invalid timezone formats", async () => {
      const availability = [
        {
          start: new Date(2010, 11, 2),
          end: new Date(2010, 11, 3),
          timeZone: "InvalidTimezone",
        },
      ];

      mockGoogleGetAvailabilityWithTimeZones.mockResolvedValueOnce(availability);

      const selectedCalendar: SelectedCalendar = buildSelectedCalendar({
        credentialId: 303,
        externalId: "externalId",
        integration: "google_calendar",
        userId: 200,
        id: "id",
      });
      const result = await getCalendarsEventsWithTimezones(
        [buildRegularCredential(credential)],
        "2010-12-01",
        "2010-12-04",
        [selectedCalendar]
      );

      expect(result).toEqual([
        [
          {
            start: new Date(2010, 11, 2),
            end: new Date(2010, 11, 3),
            timeZone: "UTC",
          },
        ],
      ]);
    });
  });
});

describe("invalid calendar credentials", () => {
  const invalidCredential = buildRegularCredential({
    id: 303,
    type: "google_calendar",
    key: {},
    userId: 808,
    teamId: null,
    user: { email: "test@example.com" },
    appId: "exampleApp",
    invalid: true,
    delegationCredentialId: null,
  });
  const selectedFor = (credentialId: number) =>
    buildSelectedCalendar({
      credentialId,
      externalId: "externalId",
      integration: "google_calendar",
      userId: 808,
      id: "id",
    });
  const fetchers = {
    getCalendarsEvents: (selected: SelectedCalendar[]) =>
      getCalendarsEvents([invalidCredential], "2010-12-01", "2010-12-02", selected, "slots"),
    getCalendarsEventsWithTimezones: (selected: SelectedCalendar[]) =>
      getCalendarsEventsWithTimezones([invalidCredential], "2010-12-01", "2010-12-02", selected),
  };

  it.each(Object.entries(fetchers))("%s rejects when its calendar is still selected", async (_name, run) => {
    await expect(run([selectedFor(303)])).rejects.toThrow("must be reconnected");
  });

  it.each(
    Object.entries(fetchers)
  )("%s rejects a calendar without a credential id when no connection of its type works", async (_name, run) => {
    const unlinked = { ...selectedFor(303), credentialId: null };

    await expect(run([unlinked])).rejects.toThrow("must be reconnected");
  });

  it.each(Object.entries(fetchers))("%s skips it when no calendar is selected", async (_name, run) => {
    await expect(run([])).resolves.toEqual([]);
  });

  it.each(
    Object.entries(fetchers)
  )("%s rejects a calendar whose connection was not loaded", async (_name, run) => {
    await expect(run([selectedFor(999)])).rejects.toThrow("no connection that can read it");
  });
});

describe("calendars without a credential id", () => {
  const google = (id: number, invalid = false) =>
    buildRegularCredential({
      id,
      type: "google_calendar",
      key: {},
      userId: 808,
      teamId: null,
      user: { email: "test@example.com" },
      appId: "exampleApp",
      invalid,
      delegationCredentialId: null,
    });
  const unowned = {
    ...buildSelectedCalendar({
      credentialId: 1,
      externalId: "gone@example.com",
      integration: "google_calendar",
      userId: 808,
      id: "id",
    }),
    credentialId: null,
  };

  // Like Google: a calendar an account cannot see is an error only when the row names that account
  const accountsSeeing = (visible: Record<number, string[]>) => {
    const read = async ({ selectedCalendars }: { selectedCalendars: SelectedCalendar[] }) => {
      const unseen = selectedCalendars.some(
        (sc) => sc.credentialId && !visible[sc.credentialId]?.includes(sc.externalId)
      );
      if (unseen) throw new Error("notFound");
      return [];
    };
    mockGoogleGetAvailability.mockImplementation(read);
    mockGoogleGetAvailabilityWithTimeZones.mockImplementation(read);
    mockGoogleGetAvailabilityWithTitles.mockImplementation(read);
  };

  const fetchers = {
    availability: (credentials: CredentialForCalendarService[]) =>
      getCalendarsEvents(credentials, "2010-12-01", "2010-12-02", [unowned], "slots"),
    titles: (credentials: CredentialForCalendarService[]) =>
      getCalendarsEvents(credentials, "2010-12-01", "2010-12-02", [unowned], "overlay"),
    timeZones: (credentials: CredentialForCalendarService[]) =>
      getCalendarsEventsWithTimezones(credentials, "2010-12-01", "2010-12-02", [unowned]),
  };

  afterEach(() => {
    for (const mock of [
      mockGoogleGetAvailability,
      mockGoogleGetAvailabilityWithTimeZones,
      mockGoogleGetAvailabilityWithTitles,
    ]) {
      mock.mockReset().mockResolvedValue([]);
    }
  });

  describe.each(Object.entries(fetchers))("%s", (_name, run) => {
    it("rejects when the only account cannot see it", async () => {
      accountsSeeing({ 1: [] });
      await expect(run([google(1)])).rejects.toThrow();
    });

    it("rejects when none of several accounts can see it", async () => {
      accountsSeeing({ 1: [], 2: [] });
      await expect(run([google(1), google(2)])).rejects.toThrow("could not be read");
    });

    it("resolves when one of several accounts can see it", async () => {
      accountsSeeing({ 1: [], 2: ["gone@example.com"] });
      await expect(run([google(1), google(2)])).resolves.toBeDefined();
    });

    it("rejects while any connection of its type is invalid", async () => {
      accountsSeeing({ 2: ["gone@example.com"] });
      await expect(run([google(1, true), google(2)])).rejects.toThrow("must be reconnected");
    });
  });
});

describe("selected calendars that nothing reads", () => {
  const credentialOf = (id: number, type: string) =>
    buildRegularCredential({
      id,
      type,
      key: {},
      userId: 808,
      teamId: null,
      user: { email: "test@example.com" },
      appId: "exampleApp",
      invalid: false,
      delegationCredentialId: null,
    });
  const rowOf = (credentialId: number | null, integration: string) =>
    buildSelectedCalendar({ credentialId, externalId: "externalId", integration, userId: 808, id: "id" });
  const read = (credentials: CredentialForCalendarService[], rows: SelectedCalendar[]) =>
    getCalendarsEvents(credentials, "2010-12-01", "2010-12-02", rows, "slots");

  it.each([
    [
      "owned by a connection that was not loaded",
      rowOf(999, "google_calendar"),
      credentialOf(303, "google_calendar"),
    ],
    [
      "owned by a connection without a calendar service",
      rowOf(303, "unknown_calendar"),
      credentialOf(303, "unknown_calendar"),
    ],
    [
      "unowned, with only a connection without a calendar service",
      rowOf(null, "unknown_calendar"),
      credentialOf(303, "unknown_calendar"),
    ],
  ])("rejects a calendar %s", async (_name, row, credential) => {
    await expect(read([credential], [row])).rejects.toThrow("no connection that can read it");
  });

  it("stays bookable for an unowned calendar of a type the user has no connection for", async () => {
    await expect(
      read([credentialOf(303, "google_calendar")], [rowOf(null, "office365_calendar")])
    ).resolves.toEqual([[]]);
  });

  it("lets a delegated connection read a calendar of the connection it replaced", async () => {
    const delegated = { ...credentialOf(-1, "google_calendar"), delegatedToId: "delegation" };

    await expect(read([delegated], [rowOf(303, "google_calendar")])).resolves.toBeDefined();
  });
});

// CalDAV Credential Leak Prevention Tests
describe("CalDAV credential leak prevention", () => {
  function buildCalDAVCredential(data: {
    id: number;
    key: string;
    userId?: number;
  }): CredentialForCalendarService {
    return {
      id: data.id,
      type: "caldav_calendar",
      key: data.key,
      userId: data.userId || 1,
      user: { email: "test@example.com" },
      teamId: null,
      appId: "caldav-calendar",
      invalid: false,
      delegatedTo: null,
      delegationCredentialId: null,
    };
  }

  function buildCalDAVSelectedCalendar(data: {
    id: string;
    externalId: string;
    credentialId?: number;
  }): SelectedCalendar {
    return {
      id: data.id,
      userId: 1,
      integration: "caldav_calendar",
      externalId: data.externalId,
      credentialId: data.credentialId || null,
      createdAt: new Date(),
      updatedAt: new Date(),
      googleChannelId: null,
      googleChannelKind: null,
      googleChannelResourceId: null,
      googleChannelResourceUri: null,
      googleChannelExpiration: null,
      delegationCredentialId: null,
      error: null,
      lastErrorAt: null,
      watchAttempts: 0,
      unwatchAttempts: 0,
      maxAttempts: 3,
      eventTypeId: null,
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("filterSelectedCalendarsForCredential", () => {
    it("prevents CalDAV credential leak by matching server URLs", () => {
      // Setup: Two CalDAV servers with different URLs
      const serverACredential = buildCalDAVCredential({
        id: 1,
        key: "encrypted_server_a_key",
      });

      const serverBCredential = buildCalDAVCredential({
        id: 2,
        key: "encrypted_server_b_key",
      });

      // Mock encrypted credential data for different servers
      mockedSymmetricDecrypt
        .mockReturnValueOnce(
          JSON.stringify({
            username: "user_a",
            password: "pass_a",
            url: "https://server-a.example.com/dav/calendars/user/",
          })
        )
        .mockReturnValueOnce(
          JSON.stringify({
            username: "user_b",
            password: "pass_b",
            url: "https://server-b.example.com/dav/calendars/user/",
          })
        );

      // Selected calendars from both servers
      const selectedCalendars = [
        buildCalDAVSelectedCalendar({
          id: "cal_1",
          externalId: "https://server-a.example.com/dav/calendars/user/calendar1/",
          credentialId: 1,
        }),
        buildCalDAVSelectedCalendar({
          id: "cal_2",
          externalId: "https://server-b.example.com/dav/calendars/user/calendar2/",
          credentialId: 2,
        }),
      ];

      // Test Server A credential - should only return Server A calendars
      const serverACalendars = filterSelectedCalendarsForCredential(selectedCalendars, serverACredential);
      expect(serverACalendars).toHaveLength(1);
      expect(serverACalendars[0].externalId).toBe(
        "https://server-a.example.com/dav/calendars/user/calendar1/"
      );

      // Test Server B credential - should only return Server B calendars
      const serverBCalendars = filterSelectedCalendarsForCredential(selectedCalendars, serverBCredential);
      expect(serverBCalendars).toHaveLength(1);
      expect(serverBCalendars[0].externalId).toBe(
        "https://server-b.example.com/dav/calendars/user/calendar2/"
      );
    });

    it("demonstrates the credential leak that existed before the fix", () => {
      // This test shows what WOULD happen with naive filtering (integration type only)
      const serverACredential = buildCalDAVCredential({
        id: 1,
        key: "encrypted_server_a_key",
      });

      const selectedCalendars = [
        buildCalDAVSelectedCalendar({
          id: "cal_1",
          externalId: "https://server-a.example.com/dav/calendars/user/calendar1/",
          credentialId: 1,
        }),
        buildCalDAVSelectedCalendar({
          id: "cal_2",
          externalId: "https://server-b.example.com/dav/calendars/user/calendar2/",
          credentialId: 2,
        }),
      ];

      // Legacy filtering (type-only) would return ALL CalDAV calendars
      const legacyFiltering = selectedCalendars.filter((sc) => sc.integration === "caldav_calendar");
      expect(legacyFiltering).toHaveLength(2); // This demonstrates the leak - both calendars returned

      // Our new filtering prevents this
      mockedSymmetricDecrypt.mockReturnValue(
        JSON.stringify({
          username: "user_a",
          password: "pass_a",
          url: "https://server-a.example.com/dav/calendars/user/",
        })
      );

      const secureFiltering = filterSelectedCalendarsForCredential(selectedCalendars, serverACredential);
      expect(secureFiltering).toHaveLength(1); // Only calendars from matching server
      expect(secureFiltering[0].externalId).toContain("server-a.example.com");
    });

    describe("rows that name their connection", () => {
      const onServer = (host: string) =>
        JSON.stringify({ username: "u", password: "p", url: `https://${host}/dav/` });
      const account = (id: number) => buildCalDAVCredential({ id, key: `key_${id}` });
      const row = (credentialId?: number, host = "dav.example.com") =>
        buildCalDAVSelectedCalendar({ id: "cal", externalId: `https://${host}/dav/cal/`, credentialId });
      const read = (rows: SelectedCalendar[]) =>
        getCalendarsEvents([account(1), account(2)], "2030-01-01", "2030-01-02", rows, "slots");

      it("does not send a calendar to another account on the same server", () => {
        mockedSymmetricDecrypt.mockReturnValue(onServer("dav.example.com"));

        const sent = filterSelectedCalendarsForCredential([row(1), row(2)], account(1));

        expect(sent.map((calendar) => calendar.credentialId)).toEqual([1]);
      });

      it("reads a calendar whose address is on another host than its account's", () => {
        mockedSymmetricDecrypt.mockReturnValue(onServer("dav.example.com"));

        expect(filterSelectedCalendarsForCredential([row(1, "p01.example.com")], account(1))).toHaveLength(1);
      });

      it("matches a calendar without an owner by its host only", () => {
        mockedSymmetricDecrypt.mockReturnValue(onServer("dav.example.com"));

        const sent = filterSelectedCalendarsForCredential(
          [row(), row(undefined, "evil.example")],
          account(1)
        );

        expect(sent.map((calendar) => calendar.externalId)).toEqual(["https://dav.example.com/dav/cal/"]);
      });

      it("rejects when no loaded account matches a selected calendar", async () => {
        mockedSymmetricDecrypt.mockReturnValue(onServer("dav.example.com"));

        await expect(read([row(undefined, "other.example")])).rejects.toThrow(
          "no connection that can read it"
        );
        await expect(read([row(3)])).rejects.toThrow("no connection that can read it");
      });
    });

    it("handles non-CalDAV calendars normally", () => {
      const googleCredential: CredentialForCalendarService = {
        id: 1,
        type: "google_calendar",
        key: "google_key",
        userId: 1,
        user: { email: "test@example.com" },
        teamId: null,
        appId: "google-calendar",
        invalid: false,
        delegatedTo: null,
        delegationCredentialId: null,
      };

      const selectedCalendars = [
        buildCalDAVSelectedCalendar({
          id: "cal_1",
          externalId: "https://server-a.example.com/dav/calendars/user/calendar1/",
        }),
        {
          ...buildCalDAVSelectedCalendar({
            id: "cal_2",
            externalId: "primary",
          }),
          integration: "google_calendar",
        },
      ];

      const googleCalendars = filterSelectedCalendarsForCredential(selectedCalendars, googleCredential);
      expect(googleCalendars).toHaveLength(1);
      expect(googleCalendars[0].integration).toBe("google_calendar");
    });

    it("handles invalid CalDAV credential URLs gracefully", () => {
      const invalidCredential = buildCalDAVCredential({
        id: 1,
        key: "encrypted_invalid_key",
      });

      mockedSymmetricDecrypt.mockReturnValue(
        JSON.stringify({
          username: "user",
          password: "pass",
          url: "invalid-url-format",
        })
      );

      const selectedCalendars = [
        buildCalDAVSelectedCalendar({
          id: "cal_1",
          externalId: "https://server-a.example.com/dav/calendars/user/calendar1/",
        }),
      ];

      const result = filterSelectedCalendarsForCredential(selectedCalendars, invalidCredential);
      expect(result).toHaveLength(0); // Should return empty array for safety
    });
  });
});
