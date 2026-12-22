// @vitest-environment node
import { randomBytes } from "node:crypto";
import process from "node:process";
import createOAuthAppCredential from "@calcom/app-store/_utils/oauth/createOAuthAppCredential";
import { markTokenAsExpired } from "@calcom/app-store/_utils/oauth/markTokenAsExpired";
import { CalendarAuth } from "@calcom/app-store/googlecalendar/lib/CalendarAuth";
import BuildZohoCalendarService from "@calcom/app-store/zohocalendar/lib/CalendarService";
import ZoomVideoApiAdapter from "@calcom/app-store/zoomvideo/lib/VideoApiAdapter";
import { GOOGLE_CALENDAR_SCOPES } from "@calcom/lib/constants";
import { readCredentialKey, toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";
import prisma from "@calcom/prisma";
import { credentialForCalendarServiceSelect } from "@calcom/prisma/selects/credential";
import type { NextApiRequest, NextApiResponse } from "next";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { googleRefresh, googleSetCredentials } = vi.hoisted(() => ({
  googleRefresh: vi.fn(),
  googleSetCredentials: vi.fn(),
}));

vi.mock("googleapis-common", async (importOriginal) => ({
  ...(await importOriginal<typeof import("googleapis-common")>()),
  OAuth2Client: class {
    private credentials: { expiry_date?: number } = {};
    async getToken() {
      return {
        tokens: {
          access_token: "SENTINEL_CONNECTED",
          refresh_token: "SENTINEL_REFRESH",
          token_type: "Bearer",
          expiry_date: Date.now() + 3600 * 1000,
          scope: GOOGLE_CALENDAR_SCOPES.join(" "),
        },
      };
    }
    setCredentials(credentials: { expiry_date?: number }) {
      this.credentials = credentials;
      googleSetCredentials(credentials);
    }
    isTokenExpiring() {
      return (this.credentials.expiry_date ?? 0) <= Date.now();
    }
    async refreshToken(refreshToken: string) {
      return googleRefresh(refreshToken);
    }
  },
}));

vi.mock("@googleapis/calendar", () => ({
  calendar_v3: {
    Calendar: class {
      calendars = { get: async () => ({ data: { id: "host@example.com", timeZone: "UTC" } }) };
      calendarList = { list: async () => ({ data: { items: [] } }) };
    },
  },
}));
vi.mock("@calcom/app-store/googlecalendar/lib/getGoogleAppKeys", () => ({
  getGoogleAppKeys: async () => ({ client_id: "id", client_secret: "secret", redirect_uris: ["uri"] }),
}));
vi.mock("@calcom/app-store/zoomvideo/lib/getZoomAppKeys", () => ({
  getZoomAppKeys: async () => ({ client_id: "id", client_secret: "secret" }),
}));
vi.mock("@calcom/app-store/_utils/getAppKeysFromSlug", () => ({
  default: async () => ({ client_id: "id", client_secret: "secret" }),
}));
vi.mock("@calcom/app-store/_utils/oauth/requireOAuthState", () => ({
  requireOAuthState: () => ({}),
}));

const PREFIX = "CALCOM_KEYRING_CREDENTIALS_";
const KEY_NAMES = ["CURRENT", "K1"].map((suffix) => `${PREFIX}${suffix}`);
const savedEnv = Object.fromEntries(KEY_NAMES.map((name) => [name, process.env[name]]));

const HOUR = 3600 * 1000;
const APPS = [
  { slug: "google-calendar", dirName: "googlecalendar" },
  { slug: "zohocalendar", dirName: "zohocalendar" },
  { slug: "zoom", dirName: "zoomvideo" },
];

let userId: number;
let issued = 0;
const providerCalls: { url: string; authorization: string | null }[] = [];

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

async function providerFetch(input: RequestInfo | URL, init?: RequestInit) {
  const url = String(input);
  providerCalls.push({ url, authorization: new Headers(init?.headers).get("authorization") });

  if (url.includes("/oauth/v2/token") || url === "https://zoom.us/oauth/token") {
    issued += 1;
    return json({
      access_token: `SENTINEL_ACCESS_${issued}`,
      refresh_token: `SENTINEL_REFRESH_${issued}`,
      token_type: "bearer",
      scope: "meeting:write",
      expires_in: 3600,
    });
  }
  if (url.startsWith("https://api.zoom.us/")) return json({ page_size: 300, total_records: 0, meetings: [] });
  if (url.endsWith("/api/v1/calendars")) {
    return json({
      calendars: [{ uid: `zoho-${userId}`, name: "Main", isdefault: true, privilege: "owner" }],
    });
  }
  if (url.endsWith("/oauth/user/info")) return json({ Email: "host@example.com" });
  throw new Error(`Unexpected request to ${url}`);
}

const lastAuthorization = (host: string) =>
  providerCalls.filter((call) => call.url.includes(host)).at(-1)?.authorization;

/** A credential as a later request would load it */
async function load(id: number) {
  const row = await prisma.credential.findUniqueOrThrow({
    where: { id },
    select: credentialForCalendarServiceSelect,
  });
  return { ...row, delegatedTo: null, delegatedToId: null };
}

async function expectEncrypted(id: number) {
  const [row] = await prisma.$queryRaw<{ keyText: string; encryptedKey: string; whole: string }[]>`
    SELECT "key"::text AS "keyText", "encryptedKey", "Credential"::text AS "whole"
    FROM "Credential" WHERE "id" = ${id}`;
  expect(row.keyText).toBe("{}");
  expect(JSON.parse(row.encryptedKey)).toMatchObject({ ring: "CREDENTIALS", kid: "K1" });
  expect(row.whole).not.toContain("SENTINEL");
}

async function tokenOf(id: number) {
  return readCredentialKey(await load(id)) as { access_token: string; refresh_token: string };
}

/** What a release without encryption does: it writes the key column only */
async function oldReleaseWrite(id: number, key: Record<string, string | number>) {
  await prisma.credential.update({ where: { id }, data: { key } });
}

/** Zoho keeps its own expiry field, which the shared OAuth helper does not touch */
async function expire(id: number) {
  const credential = await load(id);
  if (credential.type !== "zoho_calendar") return markTokenAsExpired(credential);
  const key = { ...(await tokenOf(id)), expires_in: 0 };
  await prisma.credential.update({
    where: { id },
    data: toStoredCredentialKey({ type: credential.type, key }),
  });
}

/** Runs a provider's real connect route and returns the id of the connection it saved */
async function connectThroughCallback(route: string, type: string, installedAt: string) {
  const req = {
    method: "GET",
    query: { code: "code" },
    session: { user: { id: userId } },
  } as unknown as NextApiRequest;
  const res = {
    redirect: vi.fn(),
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
    end: vi.fn(),
    setHeader: vi.fn(),
  };
  // Loaded by name so that the features type check does not follow it into route code it cannot type
  const { default: callback } = await vi.importActual<{
    default: (req: NextApiRequest, res: NextApiResponse) => Promise<unknown>;
  }>(route);
  await callback(req, res as unknown as NextApiResponse);
  expect(res.redirect).toHaveBeenCalledWith(`/apps/installed/calendar?hl=${installedAt}`);
  const { id } = await prisma.credential.findFirstOrThrow({
    where: { userId, type },
    select: { id: true },
  });
  return id;
}

const connectGoogle = () =>
  connectThroughCallback(
    "@calcom/app-store/googlecalendar/api/callback",
    "google_calendar",
    "google-calendar"
  );

async function connectZoom() {
  const req = { session: { user: { id: userId } }, query: {} } as unknown as NextApiRequest;
  const credential = await createOAuthAppCredential(
    { appId: "zoom", type: "zoom_video" },
    {
      access_token: "SENTINEL_CONNECTED",
      refresh_token: "SENTINEL_REFRESH",
      token_type: "bearer",
      scope: "meeting:write",
      expiry_date: Date.now() + HOUR,
    },
    req
  );
  return credential.id;
}

const connectZoho = () =>
  connectThroughCallback("@calcom/app-store/zohocalendar/api/callback", "zoho_calendar", "zohocalendar");

// Each provider's way of using a connection, which refreshes it first when it has expired
const providers = [
  {
    type: "google_calendar",
    connect: connectGoogle,
    use: async (id: number) => {
      await new CalendarAuth(await load(id)).getClient();
      return (googleSetCredentials.mock.calls.at(-1)?.[0] as { access_token: string }).access_token;
    },
  },
  {
    type: "zoho_calendar",
    connect: connectZoho,
    use: async (id: number) => {
      await BuildZohoCalendarService(await load(id)).listCalendars();
      return lastAuthorization("/api/v1/calendars")?.replace("Bearer ", "");
    },
  },
  {
    type: "zoom_video",
    connect: connectZoom,
    use: async (id: number) => {
      await ZoomVideoApiAdapter(await load(id))?.getAvailability();
      return lastAuthorization("api.zoom.us")?.replace("Bearer ", "");
    },
  },
];

describe("encrypted connections against Postgres", () => {
  beforeAll(async () => {
    for (const app of APPS) {
      await prisma.app.upsert({ where: { slug: app.slug }, create: app, update: {} });
    }
    const unique = randomBytes(6).toString("hex");
    const user = await prisma.user.create({
      data: { email: `encryption-${unique}@example.com`, username: `encryption-${unique}` },
      select: { id: true },
    });
    userId = user.id;
  });

  beforeEach(() => {
    process.env[`${PREFIX}K1`] = randomBytes(32).toString("base64");
    process.env[`${PREFIX}CURRENT`] = "K1";
    providerCalls.length = 0;
    vi.stubGlobal("fetch", vi.fn(providerFetch));
    googleRefresh.mockImplementation(async () => {
      issued += 1;
      const data = {
        access_token: `SENTINEL_ACCESS_${issued}`,
        token_type: "Bearer",
        expiry_date: Date.now() + HOUR,
      };
      return { res: { data, status: 200, statusText: "OK" } };
    });
  });

  afterEach(async () => {
    await prisma.selectedCalendar.deleteMany({ where: { userId } });
    await prisma.credential.deleteMany({ where: { userId } });
    vi.unstubAllGlobals();
  });

  afterAll(async () => {
    await prisma.user.delete({ where: { id: userId } });
    for (const name of KEY_NAMES) {
      if (savedEnv[name] === undefined) delete process.env[name];
      else process.env[name] = savedEnv[name];
    }
  });

  describe.each(providers)("$type", ({ connect, use }) => {
    it("stores a new connection encrypted and can use it", async () => {
      const id = await connect();

      await expectEncrypted(id);
      const { access_token } = await tokenOf(id);
      expect(access_token).toContain("SENTINEL");
      expect(await use(id)).toBe(access_token);
    });

    it("gives the refreshed token to the next request, which stays encrypted", async () => {
      const id = await connect();
      const before = (await tokenOf(id)).access_token;

      await expire(id);
      await expectEncrypted(id);
      const refreshed = await use(id);

      expect(refreshed).toMatch(/^SENTINEL_ACCESS_/);
      expect(refreshed).not.toBe(before);
      await expectEncrypted(id);
      expect((await tokenOf(id)).access_token).toBe(refreshed);
      expect(await use(id)).toBe(refreshed);
    });

    it("prefers what an older release wrote and encrypts it on the next refresh", async () => {
      const id = await connect();
      const current = await tokenOf(id);
      await oldReleaseWrite(id, {
        ...current,
        access_token: "SENTINEL_OLD_RELEASE",
        expiry_date: Date.now() + HOUR,
        expires_in: Math.round((Date.now() + HOUR) / 1000),
      });

      expect((await tokenOf(id)).access_token).toBe("SENTINEL_OLD_RELEASE");

      await expire(id);
      await expectEncrypted(id);
      expect(await use(id)).toMatch(/^SENTINEL_ACCESS_/);
      await expectEncrypted(id);
    });
  });

  it("carries the encrypted key through a user's nested credentials", async () => {
    const ids = [await connectGoogle(), await connectZoom()];

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { credentials: { select: credentialForCalendarServiceSelect, orderBy: { id: "asc" } } },
    });
    const withEverything = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { credentials: true },
    });

    for (const credentials of [user.credentials, withEverything.credentials]) {
      expect(credentials.map((credential) => credential.id).sort()).toEqual(ids.sort());
      for (const credential of credentials) {
        expect(readCredentialKey(credential)).toMatchObject({ access_token: "SENTINEL_CONNECTED" });
      }
    }
  });
});
