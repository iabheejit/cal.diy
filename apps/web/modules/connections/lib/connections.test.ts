import { describe, expect, it } from "vitest";
import type { AppItem, CalendarConnection, ConnectedCalendarsData } from "./connections";
import {
  getBusyCalendars,
  getConnectionStatus,
  getDefaultVideoSlug,
  getExpiredCredentialIds,
  getOfferedCalendarApps,
  getSaveTargets,
  getVideoStatus,
  withCalendarSelection,
} from "./connections";

const calendar = (externalId: string, credentialId: number, overrides = {}) => ({
  externalId,
  integration: "google_calendar",
  name: externalId,
  primary: null,
  readOnly: false,
  isSelected: false,
  credentialId,
  delegationCredentialId: null,
  ...overrides,
});

const connection = (credentialId: number, overrides = {}) =>
  ({
    integration: { type: "google_calendar", slug: "google-calendar", name: "Google Calendar" },
    credentialId,
    delegationCredentialId: null,
    calendars: [],
    ...overrides,
  }) as unknown as CalendarConnection;

const zoho = { type: "zoho_calendar", slug: "zohocalendar", name: "Zoho Calendar" };

const app = (overrides = {}) =>
  ({
    type: "google_calendar",
    slug: "google-calendar",
    isGlobal: false,
    teams: [],
    userCredentialIds: [],
    invalidCredentialIds: [],
    ...overrides,
  }) as unknown as AppItem;

describe("getConnectionStatus", () => {
  it.each([
    ["connected", connection(1), []],
    ["expired", connection(1, { error: { message: "x" }, calendars: undefined }), [1]],
    ["unreadable", connection(1, { error: { message: "x" }, calendars: undefined }), [2]],
    ["unreadable", connection(1, { calendars: undefined }), []],
  ])("is %s", (status, item, expired) => {
    expect(getConnectionStatus(item, new Set(expired))).toBe(status);
  });

  it("collects the expired credentials of every app", () => {
    const apps = [app({ invalidCredentialIds: [1] }), app({ invalidCredentialIds: [4, 5] })];
    expect(Array.from(getExpiredCredentialIds(apps))).toEqual([1, 4, 5]);
  });
});

describe("getOfferedCalendarApps", () => {
  const apps = [app({ type: "apple_calendar" }), app({ type: "zoho_calendar" }), app()];

  it("offers Google and Zoho, and leaves other calendars to the app store", () => {
    expect(getOfferedCalendarApps(apps, []).map(({ type }) => type)).toEqual([
      "google_calendar",
      "zoho_calendar",
    ]);
  });

  it("does not offer what is connected or switched off", () => {
    expect(getOfferedCalendarApps(apps, [connection(1)]).map(({ type }) => type)).toEqual(["zoho_calendar"]);
    expect(getOfferedCalendarApps([], [])).toEqual([]);
  });
});

describe("getBusyCalendars", () => {
  it("lists every calendar with its account, and keeps the ones that disappeared", () => {
    const result = getBusyCalendars(
      [
        connection(1, {
          primary: { email: "asha@example.com" },
          calendars: [calendar("work", 1, { isSelected: true }), calendar("x", 1, { name: "" })],
          missingCalendars: [calendar("gone", 1, { isSelected: true })],
        }),
        connection(2, { error: { message: "x" }, calendars: undefined }),
      ],
      "Nameless"
    );

    expect(result.map(({ name, isSelected, isMissing }) => [name, isSelected, isMissing])).toEqual([
      ["work", true, false],
      ["Nameless", false, false],
      ["gone", true, true],
    ]);
    expect(result[0].source).toBe("Google Calendar · asha@example.com");
  });
});

describe("getSaveTargets", () => {
  it("leaves out calendars that can't be written to", () => {
    const connections = [
      connection(1, { calendars: [calendar("a", 1), calendar("b", 1, { readOnly: true })] }),
    ];
    expect(getSaveTargets(connections, "Nameless").map(({ externalId }) => externalId)).toEqual(["a"]);
  });

  it("lists a shared calendar once, through the connection the server would use", () => {
    const connections = [
      connection(1, { calendars: [calendar("shared", 1)] }),
      connection(-1, { delegationCredentialId: "d", calendars: [calendar("shared", -1)] }),
    ];
    expect(getSaveTargets(connections, "Nameless").map(({ credentialId }) => credentialId)).toEqual([-1]);
  });

  it("keeps calendars of two providers apart, even with the same id", () => {
    const connections = [
      connection(1, { calendars: [calendar("same", 1)] }),
      connection(2, { integration: zoho, calendars: [calendar("same", 2)] }),
    ];
    expect(getSaveTargets(connections, "Nameless")).toHaveLength(2);
  });
});

describe("withCalendarSelection", () => {
  const data = {
    connectedCalendars: [
      connection(1, {
        calendars: [calendar("a", 1), calendar("b", 1)],
        missingCalendars: [calendar("gone", 1)],
      }),
      connection(2, { calendars: [calendar("a", 2)] }),
    ],
    destinationCalendar: {},
  } as unknown as ConnectedCalendarsData;
  const find = (key: string, from = data) => {
    const match = getBusyCalendars(from.connectedCalendars, "").find((item) => item.key === key);
    if (!match) throw new Error(`No calendar ${key}`);
    return match;
  };

  it("changes the calendar on every connection that lists it, without touching the old data", () => {
    const updated = withCalendarSelection(data, find("1:a"), true);

    expect(find("1:a", updated).isSelected).toBe(true);
    expect(find("2:a", updated).isSelected).toBe(true);
    expect(find("1:b", updated).isSelected).toBe(false);
    expect(find("1:a").isSelected).toBe(false);
  });

  it("drops a calendar that disappeared once it is unticked", () => {
    const updated = withCalendarSelection(data, find("1:gone"), false);
    expect(updated.connectedCalendars[0].missingCalendars).toEqual([]);
  });
});

describe("video apps", () => {
  const meet = app({ type: "google_video", slug: "google-meet", userCredentialIds: [3] });
  const zoom = app({ type: "zoom_video", slug: "zoom", userCredentialIds: [4], invalidCredentialIds: [4] });

  it("says Google Meet needs a Google calendar", () => {
    expect(getVideoStatus(meet, false)).toBe("needs_google_calendar");
    expect(getVideoStatus(meet, true)).toBe("connected");
  });

  it("is expired only when no connection is left that works", () => {
    expect(getVideoStatus(zoom, true)).toBe("expired");
    expect(getVideoStatus({ ...zoom, userCredentialIds: [4, 5] }, true)).toBe("connected");
    expect(getVideoStatus(app({ slug: "daily-video", isGlobal: true }), false)).toBe("connected");
  });

  it("falls back to Cal Video, as new events do, but only when it is set up", () => {
    const calVideo = app({ slug: "daily-video", isGlobal: true });
    expect(getDefaultVideoSlug([meet, calVideo], undefined)).toBe("daily-video");
    expect(getDefaultVideoSlug([meet], undefined)).toBeUndefined();
    expect(getDefaultVideoSlug([meet, calVideo], "google-meet")).toBe("google-meet");
    expect(getDefaultVideoSlug([meet], "zoom")).toBeUndefined();
    expect(getDefaultVideoSlug([meet, calVideo], "zoom")).toBe("daily-video");
  });
});
