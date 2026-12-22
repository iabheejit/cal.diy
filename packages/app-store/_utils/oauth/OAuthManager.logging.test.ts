import { afterEach, describe, expect, it, vi } from "vitest";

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

import { OAuthManager } from "./OAuthManager";

function buildManager(tokenResponse: object, expiresInMs = 60 * 60 * 1000) {
  return new OAuthManager({
    credentialSyncVariables: {
      APP_CREDENTIAL_SHARING_ENABLED: false,
      CREDENTIAL_SYNC_SECRET: undefined,
      CREDENTIAL_SYNC_SECRET_HEADER_NAME: "secret-header",
      CREDENTIAL_SYNC_ENDPOINT: undefined,
    },
    resourceOwner: { type: "user", id: 1 },
    appSlug: "demo-app",
    currentTokenObject: {
      access_token: "SENTINEL_ACCESS",
      refresh_token: "SENTINEL_REFRESH",
      expiry_date: Date.now() + expiresInMs,
    },
    fetchNewTokenObject: async () => Response.json(tokenResponse),
    isTokenObjectUnusable: async () => null,
    isAccessTokenUnusable: async () => null,
    invalidateTokenObject: vi.fn(),
    expireAccessToken: vi.fn(),
    updateTokenObject: vi.fn(),
  });
}

const options = { method: "POST", body: "SENTINEL_BODY", headers: { "x-key": "SENTINEL_HEADER" } };

describe("OAuthManager logging", () => {
  afterEach(() => {
    logCalls.length = 0;
    vi.unstubAllGlobals();
  });

  it.each(["request", "requestRaw"] as const)("%s logs no header or body", async (method) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ secret: "SENTINEL_RESPONSE" })));

    await buildManager({})[method]({ url: "https://example.com/api", options });

    expect(logCalls.length).toBeGreaterThan(0);
    expect(JSON.stringify(logCalls)).not.toContain("SENTINEL");
  });

  it("logs only key names when the token response cannot be parsed", async () => {
    const manager = buildManager({ refresh_token: "SENTINEL_NEW_REFRESH" }, -1000);

    await expect(manager.getTokenObjectOrFetch()).rejects.toThrow();

    const logged = JSON.stringify(logCalls);
    expect(logged).toContain("refresh_token");
    expect(logged).not.toContain("SENTINEL");
  });
});
