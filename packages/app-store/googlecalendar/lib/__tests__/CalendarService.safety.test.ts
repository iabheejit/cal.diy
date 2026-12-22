import { inspect } from "node:util";
import type { CalendarServiceEvent } from "@calcom/types/Calendar";
import type { CredentialForCalendarServiceWithEmail } from "@calcom/types/Credential";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BuildCalendarService, { createGoogleCalendarServiceWithGoogleType } from "../CalendarService";

const mocks = vi.hoisted(() => ({
  logCalls: [] as unknown[][],
  query: vi.fn(),
  patch: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  listEvents: vi.fn(),
  listCalendars: vi.fn(),
  getCalendar: vi.fn(),
}));

vi.mock("@calcom/lib/logger", () => {
  const record = (...args: unknown[]) => {
    mocks.logCalls.push(args);
  };
  const logger = {
    silly: record,
    trace: record,
    debug: record,
    info: record,
    warn: record,
    error: record,
    fatal: record,
    getSubLogger: () => logger,
  };
  return { default: logger };
});
vi.mock("../CalendarAuth", () => ({
  CalendarAuth: class {
    authManager = {
      request: async (run: () => Promise<{ json: () => Promise<unknown> }>) => ({
        json: await (await run()).json(),
      }),
    };
    getClient = async () => ({
      freebusy: { query: mocks.query },
      events: { update: mocks.update, patch: mocks.patch, delete: mocks.remove, list: mocks.listEvents },
      calendarList: { list: mocks.listCalendars },
      calendars: { get: mocks.getCalendar },
    });
  },
}));

const credential = {
  id: 1,
  type: "google_calendar",
  key: {},
  userId: 1,
  user: { email: "me@example.com" },
  delegatedTo: null,
} as unknown as CredentialForCalendarServiceWithEmail;

const selected = (externalId: string, credentialId: number | null = 1) => ({
  externalId,
  credentialId,
  integration: "google_calendar",
});

const availability = (selectedCalendars = [selected("me@example.com")], dateTo = "2030-01-08T00:00:00Z") =>
  BuildCalendarService(credential).getAvailability({
    dateFrom: "2030-01-01T00:00:00Z",
    dateTo,
    selectedCalendars,
    mode: "slots",
  });

const unread = (id: string, reason: string) => ({
  data: { calendars: { [id]: { errors: [{ reason }], busy: [] } } },
  status: 200,
  statusText: "OK",
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.logCalls.length = 0;
});

describe("Google free/busy errors", () => {
  it.each([
    "internalError",
    "notFound",
  ])("rejects when this account's calendar reports %s", async (reason) => {
    mocks.query.mockResolvedValue(unread("me@example.com", reason));

    await expect(availability()).rejects.toThrow("could not read");
  });

  it("ignores a calendar that belongs to another account", async () => {
    mocks.query.mockResolvedValue(unread("other@example.com", "notFound"));

    await expect(
      availability([selected("me@example.com"), selected("other@example.com", 2)])
    ).resolves.toEqual([]);
  });

  it("ignores a Google holiday calendar, which has no free/busy", async () => {
    const holiday = "en.indian#holiday@group.v.calendar.google.com";
    mocks.query.mockResolvedValue(unread(holiday, "notFound"));

    await expect(availability([selected(holiday)])).resolves.toEqual([]);
  });

  it("reads a long range to its very end and rejects a missing chunk", async () => {
    mocks.query.mockResolvedValue({ data: { calendars: {} }, status: 200, statusText: "OK" });
    await availability(undefined, "2030-06-30T21:36:00Z");

    expect(mocks.query.mock.calls.at(-1)?.[0].requestBody.timeMax).toBe("2030-06-30T21:36:00.000Z");

    mocks.query.mockResolvedValue({ data: {}, status: 200, statusText: "OK" });
    await expect(availability(undefined, "2030-06-30T21:36:00Z")).rejects.toThrow("No response");
  });
});

describe("Google write failures", () => {
  const event = {
    title: "Meeting",
    startTime: "2030-01-01T10:00:00Z",
    endTime: "2030-01-01T10:30:00Z",
    organizer: { timeZone: "UTC", email: "me@example.com", language: { translate: (k: string) => k } },
    attendees: [
      {
        email: "SENTINEL_EMAIL@example.com",
        name: "SENTINEL_NAME",
        language: { translate: (k: string) => k },
      },
    ],
    additionalNotes: "SENTINEL_NOTES",
    location: "SENTINEL_LOCATION",
  } as unknown as CalendarServiceEvent;

  const failure = Object.assign(new Error("Backend Error"), {
    code: 500,
    config: { body: "SENTINEL_BODY", data: "SENTINEL_DATA" },
  });

  it.each(["updateEvent", "deleteEvent"] as const)("logs no event details when %s fails", async (method) => {
    mocks.update.mockRejectedValue(failure);
    mocks.remove.mockRejectedValue(failure);
    const consoleError = vi.spyOn(console, "error");

    await expect(BuildCalendarService(credential)[method]("uid", event, "cal")).rejects.toThrow(
      "Backend Error"
    );

    expect(mocks.logCalls.length).toBeGreaterThan(0);
    expect(JSON.stringify([mocks.logCalls, consoleError.mock.calls])).not.toContain("SENTINEL");
  });
});

describe("Google read failures", () => {
  const params = {
    dateFrom: "2030-01-01T00:00:00Z",
    dateTo: "2030-01-08T00:00:00Z",
    selectedCalendars: [selected("SENTINEL_CALENDAR@example.com")],
    mode: "slots" as const,
  };
  const service = () => createGoogleCalendarServiceWithGoogleType(credential);
  const reads: [string, () => Promise<unknown> | undefined][] = [
    ["getAvailability", () => service().getAvailability(params)],
    ["getAvailabilityWithTimeZones", () => service().getAvailabilityWithTimeZones?.(params)],
    ["getAvailabilityWithTitles", () => service().getAvailabilityWithTitles?.(params)],
    ["listCalendars", () => service().listCalendars()],
    ["getPrimaryCalendar", () => service().getPrimaryCalendar()],
    ["getMainTimeZone", () => service().getMainTimeZone?.()],
  ];

  it.each(reads)("logs no token when %s fails", async (_name, read) => {
    const failure = Object.assign(new Error("Backend Error"), {
      code: 500,
      config: { headers: { Authorization: "Bearer SENTINEL_TOKEN" } },
      response: { data: "SENTINEL_BODY" },
    });
    for (const mock of [mocks.query, mocks.listEvents, mocks.listCalendars, mocks.getCalendar]) {
      mock.mockRejectedValue(failure);
    }

    await expect(read()).rejects.toThrow("Backend Error");

    // The logger prints objects whole, so what an argument holds counts even if it is not enumerable
    const logged = inspect(mocks.logCalls, { depth: null });
    expect(logged).toContain("Backend Error");
    expect(logged).not.toContain("SENTINEL");
  });
});
