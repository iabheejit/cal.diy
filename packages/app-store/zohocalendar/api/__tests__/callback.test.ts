import prismaMock from "@calcom/testing/lib/__mocks__/prisma";
import getCalendarsEvents from "@calcom/features/calendars/lib/getCalendarsEvents";
import { readCredentialKey } from "@calcom/lib/crypto/credentialKey";
import type { NextApiRequest, NextApiResponse } from "next";
import { createMocks } from "node-mocks-http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeOAuthState } from "../../../_utils/oauth/encodeOAuthState";
import handler from "../callback";

vi.mock("@calcom/lib/server/defaultHandler", () => ({
  defaultHandler: (map: { GET: Promise<{ default: unknown }> }) => async (req: unknown, res: unknown) => {
    const get = (await map.GET).default as (req: unknown, res: unknown) => Promise<void>;
    await get(req, res);
  },
}));

vi.mock("@calcom/app-store/_utils/getCalendar", () => ({
  getCalendar: vi.fn().mockResolvedValue({ getAvailability: async () => [] }),
}));

vi.mock("../../../_utils/getAppKeysFromSlug", () => ({
  default: vi.fn().mockResolvedValue({ client_id: "client-id", client_secret: "client-secret" }),
}));

const log = vi.hoisted(() => {
  const logger = {
    silly: vi.fn(),
    trace: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    getSubLogger: () => logger,
  };
  return logger;
});
vi.mock("@calcom/lib/logger", () => ({ default: log }));

const revokeOAuthToken = vi.hoisted(() => vi.fn());
vi.mock("../../../_utils/oauth/revokeOAuthToken", () => ({ revokeOAuthToken }));

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const session = { user: { id: 1 } };

function signedState() {
  return encodeOAuthState({
    query: { state: JSON.stringify({ returnTo: "", onErrorReturnTo: "", fromApp: true }) },
    session,
  } as unknown as NextApiRequest) as string;
}

async function callback(query: Record<string, string>) {
  const { req, res } = createMocks({ method: "GET", query });
  Object.assign(req, { session });
  await (handler as unknown as (req: NextApiRequest, res: NextApiResponse) => Promise<void>)(
    req as unknown as NextApiRequest,
    res as unknown as NextApiResponse
  );
  return res._getRedirectUrl() as string;
}

function serve(token: { body: unknown; status?: number }, calendars: unknown = { calendars: [] }) {
  fetchMock.mockImplementation(async (input: string) =>
    input.includes("/oauth/v2/token") ? json(token.body, token.status) : json(calendars)
  );
}

const goodToken = { body: { access_token: "access", refresh_token: "refresh", expires_in: 3600 } };
const withDefault = { calendars: [{ uid: "cal-1", isdefault: true }] };

describe("Zoho callback", () => {
  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_SECRET", "test-secret");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    revokeOAuthToken.mockReset();
    log.warn.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    ["missing", undefined],
    ["malformed", "{nope"],
    ["tampered", JSON.stringify({ nonce: "n", nonceHash: "00".repeat(32) })],
  ])("makes no token request when the state is %s", async (_name, state) => {
    const redirect = await callback(state === undefined ? { code: "c" } : { code: "c", state });

    expect(redirect).toBe("/apps/zohocalendar?error=oauth_state_invalid");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await prismaMock.credential.findMany()).toHaveLength(0);
  });

  it.each(["evil.com/", "in.evil.com"])("makes no request for location=%s", async (location) => {
    const redirect = await callback({ code: "c", location, state: signedState() });

    expect(redirect).toContain("error=zoho_unsupported_data_centre");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not exchange anything when the provider reports an error", async () => {
    const redirect = await callback({ error: "access_denied", state: signedState() });

    expect(redirect).toContain("error=oauth_access_denied");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("connects, sending the secrets in the body to the account's data centre", async () => {
    serve(goodToken, withDefault);

    const redirect = await callback({ code: "c", location: "au", state: signedState() });

    expect(redirect).not.toContain("error");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://accounts.zoho.com.au/oauth/v2/token");
    expect(new URLSearchParams(init.body).get("client_secret")).toBe("client-secret");
    const [stored] = await prismaMock.credential.findMany();
    expect(stored.key).toMatchObject({ server_location: "com.au", refresh_token: "refresh" });
    expect(await prismaMock.selectedCalendar.findMany()).toMatchObject([
      { externalId: "cal-1", credentialId: stored.id },
    ]);
  });

  it("stores no readable token when encryption is on", async () => {
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_K1", Buffer.alloc(32, 1).toString("base64"));
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_CURRENT", "K1");
    serve({ body: { ...goodToken.body, refresh_token: "SENTINEL_REFRESH" } }, withDefault);

    await callback({ code: "c", state: signedState() });

    const [stored] = await prismaMock.credential.findMany();
    expect(stored.key).toEqual({});
    expect(JSON.stringify(stored)).not.toContain("SENTINEL");
    expect(readCredentialKey(stored)).toMatchObject({ refresh_token: "SENTINEL_REFRESH" });
  });

  it.each([
    ["an error status", { body: { access_token: "a", refresh_token: "r" }, status: 500 }],
    ["an error body", { body: { error: "invalid_client" } }],
    ["no refresh token", { body: { access_token: "a" } }],
  ])("redirects with a fixed code on %s", async (_name, token) => {
    serve(token, withDefault);

    const redirect = await callback({ code: "c", state: signedState() });

    expect(redirect).toBe("/apps/zohocalendar?error=oauth_connection_failed");
    expect(await prismaMock.credential.findMany()).toHaveLength(0);
  });

  it("redirects when the token request itself fails", async () => {
    fetchMock.mockRejectedValue(new DOMException("timed out", "TimeoutError"));

    const redirect = await callback({ code: "c", state: signedState() });

    expect(redirect).toBe("/apps/zohocalendar?error=oauth_connection_failed");
    expect(await prismaMock.credential.findMany()).toHaveLength(0);
  });

  it.each([
    ["there is no default calendar", { calendars: [] }, "no_default_calendar"],
    ["the calendar list is unreadable", { error: "x" }, "oauth_connection_failed"],
  ])("revokes the new token when %s", async (_name, calendars, errorCode) => {
    serve(goodToken, calendars);

    const redirect = await callback({ code: "c", state: signedState() });

    expect(redirect).toContain(`error=${errorCode}`);
    expect(revokeOAuthToken).toHaveBeenCalledWith({
      type: "zoho_calendar",
      key: expect.objectContaining({ refresh_token: "refresh" }),
      encryptedKey: null,
    });
    expect(await prismaMock.credential.findMany()).toHaveLength(0);
  });

  describe("reconnecting", () => {
    const addCredential = (id: number, invalid: boolean) =>
      prismaMock.credential.create({
        data: { id, type: "zoho_calendar", key: {}, userId: 1, appId: "zohocalendar", invalid },
      });
    const addRow = (credentialId: number, externalId: string, eventTypeId: number | null = null) =>
      prismaMock.selectedCalendar.create({
        data: { userId: 1, integration: "zoho_calendar", externalId, credentialId, eventTypeId },
      });
    const calendars = {
      calendars: [
        { uid: "cal-1", isdefault: true, privilege: "owner" },
        { uid: "cal-2", privilege: "owner" },
      ],
    };

    it("moves every calendar of the broken connection to the new one, so slots can be checked again", async () => {
      await addCredential(50, true);
      await addRow(50, "cal-1");
      await addRow(50, "cal-1", 9);
      await addRow(50, "cal-2");
      serve(goodToken, calendars);

      const redirect = await callback({ code: "c", state: signedState() });

      expect(redirect).not.toContain("error");
      const created = (await prismaMock.credential.findMany()).find((c) => c.id !== 50);
      const rows = await prismaMock.selectedCalendar.findMany();
      expect(rows).toHaveLength(3);
      expect(rows.map((row) => row.credentialId)).toEqual([created?.id, created?.id, created?.id]);

      const credentials = [
        { id: 50, type: "zoho_calendar", invalid: true, key: {} },
        { id: created?.id, type: "zoho_calendar", invalid: false, key: {} },
      ] as unknown as Parameters<typeof getCalendarsEvents>[0];
      await expect(
        getCalendarsEvents(credentials, "2030-01-01T00:00:00Z", "2030-01-02T00:00:00Z", rows, "slots")
      ).resolves.toBeDefined();
    });

    it("leaves a delegated calendar with its delegation", async () => {
      await prismaMock.selectedCalendar.create({
        data: {
          userId: 1,
          integration: "zoho_calendar",
          externalId: "cal-1",
          delegationCredentialId: "delegation",
        },
      });
      serve(goodToken, calendars);

      await callback({ code: "c", state: signedState() });

      const delegated = (await prismaMock.selectedCalendar.findMany()).find(
        (row) => row.delegationCredentialId
      );
      expect(delegated?.credentialId ?? null).toBeNull();
    });

    it("keeps the working connection and drops the new one", async () => {
      await addCredential(50, false);
      await addRow(50, "cal-1");
      serve(goodToken, calendars);

      const redirect = await callback({ code: "c", state: signedState() });

      expect(redirect).toContain("error=account_already_linked");
      expect((await prismaMock.credential.findMany()).map((c) => c.id)).toEqual([50]);
      expect(await prismaMock.selectedCalendar.findMany()).toMatchObject([{ credentialId: 50 }]);
      expect(revokeOAuthToken).not.toHaveBeenCalled();
      expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("without revoking"), expect.any(String));
      expect(JSON.stringify(log.warn.mock.calls)).not.toMatch(/refresh|access|cal-1/);
    });
  });
});
