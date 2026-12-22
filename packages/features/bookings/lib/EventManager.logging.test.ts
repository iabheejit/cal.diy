import { deleteEvent } from "@calcom/features/calendars/lib/CalendarManager";
import { deleteMeeting } from "@calcom/features/conferencing/lib/videoClient";
import type { CalendarEvent } from "@calcom/types/Calendar";
import type { CredentialForCalendarService } from "@calcom/types/Credential";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EventManager from "./EventManager";

const logCalls = vi.hoisted(() => [] as unknown[][]);

vi.mock("@calcom/lib/logger", () => {
  const record = (...args: unknown[]) => {
    logCalls.push(args);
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
vi.mock("@calcom/features/calendars/lib/CalendarManager", () => ({
  createEvent: vi.fn(async (_credential: unknown, event: unknown) => ({
    success: true,
    type: "google_calendar",
    uid: "event-uid",
    originalEvent: event,
    createdEvent: { id: "event-id", url: "https://example.com/SENTINEL_URL" },
  })),
  updateEvent: vi.fn(),
  deleteEvent: vi.fn(),
}));

vi.mock("@calcom/features/conferencing/lib/videoClient", () => ({
  createMeeting: vi.fn(),
  updateMeeting: vi.fn(),
  deleteMeeting: vi.fn(),
}));

vi.mock("@calcom/features/credentials/repositories/CredentialRepository", () => ({
  CredentialRepository: {
    findCredentialForCalendarServiceById: async ({ id }: { id: number }) =>
      credential(id, id === 1 ? "google_calendar" : "zoom_video"),
  },
}));

const credential = (id: number, type: string) =>
  ({
    id,
    type,
    // Credentials of an unknown app are dropped, and then nothing would be logged about them
    appId: type === "zoom_video" ? "zoom" : "google-calendar",
    key: { refresh_token: "SENTINEL_TOKEN" },
    user: { email: "SENTINEL_HOST@example.com" },
    delegationCredentialId: null,
  }) as unknown as CredentialForCalendarService;

beforeEach(() => {
  logCalls.length = 0;
});

describe("EventManager calendar creation logging", () => {
  it("logs no attendee or link from the created event", async () => {
    const manager = new EventManager({
      credentials: [
        {
          id: 1,
          type: "google_calendar",
          appId: "google-calendar",
          key: { refresh_token: "SENTINEL_TOKEN" },
          user: { email: "SENTINEL_HOST@example.com" },
          delegationCredentialId: null,
        } as unknown as CredentialForCalendarService,
      ],
      destinationCalendar: null,
    });

    await manager.create({
      type: "meeting",
      location: "inPerson",
      // No credential matches this integration, which takes the fallback that logs the result
      destinationCalendar: [{ integration: "office365_calendar", externalId: "cal" }],
      attendees: [{ email: "SENTINEL_ATTENDEE@example.com" }],
    } as unknown as CalendarEvent);

    expect(logCalls.some(([message]) => message === "Created Calendar event using credential")).toBe(true);
    expect(JSON.stringify(logCalls)).not.toContain("SENTINEL");
  });

  it("logs no credential key when there is no destination calendar", async () => {
    const manager = new EventManager({
      credentials: [credential(1, "google_calendar")],
      destinationCalendar: null,
    });

    await manager.create({
      type: "meeting",
      location: "inPerson",
      destinationCalendar: [],
      attendees: [{ email: "SENTINEL_ATTENDEE@example.com" }],
    } as unknown as CalendarEvent);

    const [, details] =
      logCalls.find(([message]) => String(message).startsWith("No destination Calendar")) ?? [];
    expect(details).toContain("google-calendar");
    expect(JSON.stringify(logCalls)).not.toContain("SENTINEL");
  });
});

describe("EventManager deletion logging", () => {
  it("logs neither the request of a failed delete nor meeting links and passwords", async () => {
    const failure = Object.assign(new Error("Backend Error"), {
      code: 500,
      config: { headers: { Authorization: "Bearer SENTINEL_TOKEN" }, data: "SENTINEL_BODY" },
    });
    vi.mocked(deleteEvent).mockRejectedValue(failure);
    vi.mocked(deleteMeeting).mockRejectedValue(failure);
    const manager = new EventManager({
      credentials: [credential(1, "google_calendar"), credential(2, "zoom_video")],
      destinationCalendar: null,
    });
    const reference = {
      uid: "reference-uid",
      meetingPassword: "SENTINEL_PASSWORD",
      meetingUrl: "https://example.com/SENTINEL_URL",
    };

    await manager.deleteEventsAndMeetings({
      event: {
        type: "meeting",
        attendees: [{ email: "SENTINEL_ATTENDEE@example.com" }],
      } as unknown as CalendarEvent,
      bookingReferences: [
        { ...reference, type: "google_calendar", credentialId: 1 },
        { ...reference, type: "zoom_video", credentialId: 2 },
      ] as Parameters<typeof manager.deleteEventsAndMeetings>[0]["bookingReferences"],
    });

    const logged = JSON.stringify(logCalls);
    expect(logged).toContain("Error deleting calendar event or video meeting for booking");
    expect(logged).toContain("Backend Error");
    expect(logged).toContain("reference-uid");
    expect(logged).not.toContain("SENTINEL");
  });
});

describe("EventManager update logging", () => {
  it("logs no booking, attendee or link when a calendar update fails", async () => {
    const manager = new EventManager({
      credentials: [credential(1, "google_calendar")],
      destinationCalendar: null,
    });

    await manager
      .updateCalendarAttendees(
        {
          type: "meeting",
          attendees: [{ email: "SENTINEL_ATTENDEE@example.com" }],
        } as unknown as CalendarEvent,
        {
          id: 77,
          references: [
            {
              type: "google_calendar",
              uid: "uid",
              // Reading this fails, which is the only way into the branch that logs the booking
              get externalCalendarId(): string {
                throw new Error("unreadable");
              },
              meetingPassword: "SENTINEL_PASSWORD",
            },
          ],
        } as unknown as Parameters<typeof manager.updateCalendarAttendees>[1]
      )
      .catch(() => undefined);

    const logged = JSON.stringify(logCalls);
    expect(logged).toContain("77");
    expect(logged).not.toContain("SENTINEL");
  });
});
