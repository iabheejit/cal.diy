import prismaMock from "@calcom/testing/lib/__mocks__/prisma";
import { readCredentialKey, toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";
import type { CalendarServiceEvent } from "@calcom/types/Calendar";
import type { CredentialPayload } from "@calcom/types/Credential";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BuildCalendarService from "../CalendarService";

vi.mock("../../../_utils/getAppKeysFromSlug", () => ({
  default: vi.fn().mockResolvedValue({ client_id: "client-id", client_secret: "client-secret" }),
}));

const invalidateCredential = vi.hoisted(() => vi.fn());
vi.mock("../../../_utils/invalidateCredential", () => ({ invalidateCredential }));

const ME = "host@example.com";
const RANGE = { dateFrom: "2030-01-01T00:00:00Z", dateTo: "2030-01-08T00:00:00Z" };

const freshKey = (overrides: Record<string, unknown> = {}) => ({
  access_token: "access",
  refresh_token: "refresh",
  expires_in: Math.round(Date.now() / 1000) + 3600,
  server_location: "com",
  ...overrides,
});

const credential = (id = 1, key: Record<string, unknown> = freshKey()) =>
  ({ id, type: "zoho_calendar", key, userId: 1 }) as unknown as CredentialPayload;

const selected = (externalId: string, credentialId: number | null = 1) => ({
  externalId,
  credentialId,
  integration: "zoho_calendar",
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const timed = (start: string, end: string, extra: Record<string, unknown> = {}) => ({
  dateandtime: { start, end, timezone: "Asia/Kolkata" },
  ...extra,
});

type Routes = {
  events?: unknown[];
  freebusy?: unknown;
  calendars?: unknown[];
  override?: (url: URL, init?: RequestInit) => Response | undefined;
};

const fetchMock = vi.fn();

function serve({
  events = [],
  freebusy = { freebusy: [] },
  calendars = [{ uid: "cal-1" }],
  override,
}: Routes = {}) {
  fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const overridden = override?.(url, init);
    if (overridden) return overridden;
    if (url.pathname === "/oauth/user/info") return json({ Email: ME });
    if (url.pathname.endsWith("/calendars/freebusy")) return json(freebusy);
    if (url.pathname.endsWith("/events")) return json({ events });
    if (url.pathname.endsWith("/calendars")) return json({ calendars });
    throw new Error(`Unexpected request ${url.pathname}`);
  });
}

const urls = () => fetchMock.mock.calls.map(([input]) => new URL(input as string));
const eventRequests = () => urls().filter((url) => url.pathname.endsWith("/events"));

const availability = (selectedCalendars = [selected("cal-1")], range = RANGE, cred = credential()) =>
  BuildCalendarService(cred).getAvailability({ ...range, selectedCalendars, mode: "slots" });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  invalidateCredential.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Zoho availability", () => {
  it("blocks all-day and timed events", async () => {
    serve({
      events: [
        { isallday: true, dateandtime: { start: "20300102", end: "20300102", timezone: "Asia/Kolkata" } },
        timed("20300103T100000+0530", "20300103T110000+0530"),
      ],
    });

    expect(await availability()).toEqual([
      { start: "2030-01-01T18:30:00.000Z", end: "2030-01-02T18:30:00.000Z" },
      { start: "2030-01-03T04:30:00.000Z", end: "2030-01-03T05:30:00.000Z" },
    ]);
  });

  it("ends an all-day event after its duration, in the calendar's timezone when the event has none", async () => {
    serve({
      events: [{ isallday: true, duration: 2 * 86400000, dateandtime: { start: "20300102" } }],
      calendars: [{ uid: "cal-1", timezone: "Asia/Kolkata" }],
    });

    expect(await availability()).toEqual([
      { start: "2030-01-01T18:30:00.000Z", end: "2030-01-03T18:30:00.000Z" },
    ]);
  });

  it("places an all-day event given as instants on the right day", async () => {
    serve({
      events: [
        {
          isallday: true,
          duration: 86400000,
          dateandtime: { start: "20300101T183000Z", timezone: "Asia/Kolkata" },
        },
        { isallday: true, dateandtime: { start: "20300103T000000+0530", end: "20300103T000000+0530" } },
      ],
    });

    expect(await availability()).toEqual([
      { start: "2030-01-01T18:30:00.000Z", end: "2030-01-02T18:30:00.000Z" },
      { start: "2030-01-02T18:30:00.000Z", end: "2030-01-03T18:30:00.000Z" },
    ]);
  });

  it("covers the extra hour of an all-day event on the day the clocks go back", async () => {
    serve({
      events: [
        {
          isallday: true,
          duration: 86400000,
          dateandtime: { start: "20301103", timezone: "America/New_York" },
        },
      ],
    });

    expect(await availability()).toEqual([
      { start: "2030-11-03T04:00:00.000Z", end: "2030-11-04T05:00:00.000Z" },
    ]);
  });

  it("reads a time without an offset in the calendar's timezone, from either place Zoho puts it", async () => {
    serve({
      events: [
        { dateandtime: { start: "20300102T100000", end: "20300102T110000" } },
        { start: "20300103T100000", end: "20300103T110000" },
      ],
      calendars: [{ uid: "cal-1", timezone: "Asia/Kolkata" }],
    });

    expect((await availability()).map((busy) => busy.start)).toEqual([
      "2030-01-02T04:30:00.000Z",
      "2030-01-03T04:30:00.000Z",
    ]);
  });

  it("asks for free/busy in the documented format, without a zone suffix", async () => {
    serve();

    await availability();

    const freeBusy = urls().find((url) => url.pathname.endsWith("/freebusy")) as URL;
    expect(freeBusy.searchParams.get("sdate")).toBe("20291231T000000");
    expect(freeBusy.searchParams.get("edate")).toBe("20300109T000000");
  });

  it("blocks private and recurring instances, and skips free, deleted and declined events", async () => {
    serve({
      events: [
        timed("20300102T100000Z", "20300102T110000Z", { isprivate: true }),
        timed("20300103T100000Z", "20300103T110000Z", { rrule: "FREQ=DAILY" }),
        timed("20300104T100000Z", "20300104T110000Z", { transparency: 1 }),
        timed("20300104T120000Z", "20300104T130000Z", { estatus: "deleted" }),
        timed("20300104T140000Z", "20300104T150000Z", {
          attendees: [{ email: "Host@Example.com", status: "DECLINED" }],
        }),
        timed("20300105T100000Z", "20300105T110000Z", {
          attendees: [{ email: "other@example.com", status: "DECLINED" }],
        }),
      ],
    });

    expect((await availability()).map((busy) => busy.start)).toEqual([
      "2030-01-02T10:00:00.000Z",
      "2030-01-03T10:00:00.000Z",
      "2030-01-05T10:00:00.000Z",
    ]);
    expect(eventRequests()[0].searchParams.get("byinstance")).toBe("true");
  });

  it("merges free/busy with events and accepts the empty-range placeholder", async () => {
    serve({
      events: [{ message: "No events found." }],
      freebusy: {
        freebusy: [{ fbtype: "busy", startTime: "20300102T100000Z", endTime: "20300102T110000Z" }],
      },
    });

    expect(await availability()).toEqual([
      { start: "2030-01-02T10:00:00.000Z", end: "2030-01-02T11:00:00.000Z" },
    ]);
  });

  it.each([
    ["an expired access", 401],
    ["a server error", 500],
  ])("rejects on %s response", async (_name, status) => {
    serve({ override: (url) => (url.pathname.endsWith("/events") ? json({}, status) : undefined) });

    await expect(availability()).rejects.toThrow(`status ${status}`);
  });

  it("rejects on a body that is not JSON", async () => {
    serve({ override: (url) => (url.pathname.endsWith("/freebusy") ? new Response("<html>") : undefined) });

    await expect(availability()).rejects.toThrow();
  });

  it("rejects on an event it cannot read", async () => {
    serve({ events: [{ uid: "x" }] });

    await expect(availability()).rejects.toThrow("Unreadable Zoho event");
  });

  it("covers the whole of a long range in chunks Zoho accepts", async () => {
    serve();
    const from = Date.parse("2030-01-01T00:00:00Z");
    const to = from + 60.9 * 86400000;

    await availability([selected("cal-1")], {
      dateFrom: new Date(from).toISOString(),
      dateTo: new Date(to).toISOString(),
    });

    const parse = (value: string) =>
      Date.parse(value.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z"));
    const ranges = eventRequests().map((url) => {
      const range = JSON.parse(url.searchParams.get("range") as string);
      return [parse(range.start), parse(range.end)];
    });

    expect(ranges[0][0]).toBeLessThanOrEqual(from - 86400000);
    expect(ranges[ranges.length - 1][1]).toBeGreaterThanOrEqual(to + 86400000 - 1000);
    ranges.forEach(([start, end], i) => {
      expect(end - start).toBeLessThanOrEqual(31 * 86400000);
      if (i > 0) expect(start).toBeLessThan(ranges[i - 1][1]);
    });
  });

  it("only queries calendars that belong to this account", async () => {
    serve({ calendars: [{ uid: "mine" }, { uid: "unlinked-mine", privilege: "owner", isdefault: true }] });

    await availability([
      selected("mine", 1),
      selected("theirs", 2),
      selected("unlinked-mine", null),
      selected("unlinked-theirs", null),
    ]);

    expect(eventRequests().map((url) => url.pathname.split("/").at(-2))).toEqual(["mine", "unlinked-mine"]);
  });

  it("rejects when an owned calendar is no longer listed by the account", async () => {
    serve({ calendars: [{ uid: "other" }] });

    await expect(availability([selected("gone")])).rejects.toThrow("not in this account");
  });

  it("makes no request when no selected calendar is this account's", async () => {
    serve();

    expect(await availability([selected("theirs", 2)])).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["in", "zoho.in"],
    ["ca", "zohocloud.ca"],
  ])("uses the hosts of the %s data centre", async (location, domain) => {
    serve();

    await availability([selected("cal-1")], RANGE, credential(1, freshKey({ server_location: location })));

    expect(new Set(urls().map((url) => url.host))).toEqual(
      new Set([`accounts.${domain}`, `calendar.${domain}`])
    );
  });

  it.each(["evil.com/", "in.evil.com"])("makes no request for the stored location %s", async (location) => {
    serve();

    await expect(
      availability([selected("cal-1")], RANGE, credential(1, freshKey({ server_location: location })))
    ).rejects.toThrow("Unsupported Zoho data centre");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Zoho calendar list", () => {
  const list = async () =>
    (await BuildCalendarService(credential()).listCalendars()).map(({ externalId, primary, readOnly }) => [
      externalId,
      !!primary,
      readOnly,
    ]);

  it("includes shared calendars, which cannot be written to", async () => {
    serve({
      calendars: [
        { uid: "mine", privilege: "owner", isdefault: true },
        { uid: "shared", privilege: "view", isdefault: true },
      ],
    });

    expect(await list()).toEqual([
      ["mine", true, false],
      ["shared", false, true],
    ]);
  });

  it("keeps shared calendars when the default one has to be asked for separately", async () => {
    serve({
      calendars: [{ uid: "mine" }, { uid: "shared", privilege: "view" }],
      override: (url) =>
        url.searchParams.get("category") === "own"
          ? json({ calendars: [{ uid: "mine", isdefault: true }] })
          : undefined,
    });

    expect(await list()).toEqual([
      ["mine", true, false],
      ["shared", false, true],
    ]);
  });
});

describe("Zoho token refresh", () => {
  const expired = freshKey({ access_token: "old", expires_in: 1 });
  const tokenRequests = () =>
    fetchMock.mock.calls.filter(([input]) => String(input).includes("/oauth/v2/token"));
  const tokenRoute = (body: unknown, status = 200) => ({
    override: (url: URL) => (url.pathname === "/oauth/v2/token" ? json(body, status) : undefined),
  });
  const storedKey = (key: Record<string, unknown>, id = 1) =>
    prismaMock.credential.create({ data: { id, type: "zoho_calendar", key: key as never, userId: 1 } });

  it("makes one refresh for two parallel calls, with the secrets in the body", async () => {
    await storedKey(expired);
    serve(tokenRoute({ access_token: "new", expires_in: 3600 }));

    await Promise.all([
      availability([selected("cal-1")], RANGE, credential(1, expired)),
      availability([selected("cal-1")], RANGE, credential(1, expired)),
    ]);

    expect(tokenRequests()).toHaveLength(1);
    const [url, init] = tokenRequests()[0];
    expect(url).toBe("https://accounts.zoho.com/oauth/v2/token");
    expect(new URLSearchParams(init.body).get("refresh_token")).toBe("refresh");
  });

  it("uses a token another request already stored", async () => {
    await storedKey(freshKey({ access_token: "from-db" }));
    serve();

    await availability([selected("cal-1")], RANGE, credential(1, expired));

    expect(tokenRequests()).toHaveLength(0);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer from-db");
  });

  it("refreshes shortly before expiry", async () => {
    const nearlyExpired = freshKey({ expires_in: Math.round(Date.now() / 1000) + 30 });
    await storedKey(nearlyExpired);
    serve(tokenRoute({ access_token: "new", expires_in: 3600 }));

    await availability([selected("cal-1")], RANGE, credential(1, nearlyExpired));

    expect(tokenRequests()).toHaveLength(1);
  });

  it("rejects without using the stale token when the refresh fails", async () => {
    await storedKey(expired);
    serve(tokenRoute({}, 500));

    await expect(availability([selected("cal-1")], RANGE, credential(1, expired))).rejects.toThrow(
      "Unable to refresh"
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(invalidateCredential).not.toHaveBeenCalled();
  });

  it("marks the credential invalid on invalid_code", async () => {
    serve(tokenRoute({ error: "invalid_code" }));

    await storedKey(expired, 7);
    await expect(availability([selected("cal-1", 7)], RANGE, credential(7, expired))).rejects.toThrow(
      "Unable to refresh"
    );
    expect(invalidateCredential).toHaveBeenCalledWith(7);
  });
});

describe("Zoho writes", () => {
  const event = {
    title: "Meeting",
    startTime: "2030-01-02T15:30:00+05:30",
    endTime: "2030-01-02T16:30:00+05:30",
    organizer: { timeZone: "Asia/Kolkata" },
    attendees: [{ email: "guest@example.com" }],
    destinationCalendar: [{ externalId: "cal-1" }],
  } as unknown as CalendarServiceEvent;

  it("sends UTC dates", async () => {
    serve({ override: () => json({ events: [{ uid: "new" }] }) });

    await BuildCalendarService(credential()).createEvent(event, 1);

    const sent = JSON.parse(urls()[0].searchParams.get("eventdata") as string);
    expect(sent.dateandtime).toMatchObject({ start: "20300102T100000Z", end: "20300102T110000Z" });
  });

  it("sends the etag as a string header on delete", async () => {
    serve({ override: () => json({ events: [{ etag: 123 }] }) });

    await BuildCalendarService(credential()).deleteEvent("uid", event);

    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "DELETE", headers: { etag: "123" } });
  });

  it("treats a missing event as deleted", async () => {
    serve({ override: () => json({}, 404) });

    await expect(BuildCalendarService(credential()).deleteEvent("uid", event)).resolves.toBeUndefined();
  });
});

describe("an encrypted Zoho credential", () => {
  const useKey = (byte: number) => {
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_K1", Buffer.alloc(32, byte).toString("base64"));
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_CURRENT", "K1");
  };

  const createEncrypted = (overrides: Record<string, unknown> = {}) => {
    useKey(1);
    return prismaMock.credential.create({
      data: {
        id: 1,
        type: "zoho_calendar",
        userId: 1,
        ...toStoredCredentialKey({ type: "zoho_calendar", key: freshKey(overrides) }),
      },
    });
  };

  afterEach(() => vi.unstubAllEnvs());

  it("is read, refreshed and written back encrypted", async () => {
    const row = await createEncrypted({ expires_in: 0 });
    serve({
      override: (url) =>
        url.pathname === "/oauth/v2/token"
          ? json({ access_token: "refreshed", expires_in: 3600 })
          : undefined,
    });

    await availability(undefined, undefined, row as unknown as CredentialPayload);

    const stored = await prismaMock.credential.findUniqueOrThrow({ where: { id: 1 } });
    expect(stored.key).toEqual({});
    expect(readCredentialKey(stored)).toMatchObject({ access_token: "refreshed", refresh_token: "refresh" });
    const authorizations = fetchMock.mock.calls.map(([, init]) => init?.headers?.Authorization);
    expect(authorizations).toContain("Bearer refreshed");
  });

  it("fails without any request and stays untouched when it cannot be read", async () => {
    const row = await createEncrypted();
    useKey(2);
    serve();

    await expect(availability(undefined, undefined, row as unknown as CredentialPayload)).rejects.toThrow(
      "Unable to read the key"
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(invalidateCredential).not.toHaveBeenCalled();
    expect(await prismaMock.credential.findUniqueOrThrow({ where: { id: 1 } })).toEqual(row);
  });
});
