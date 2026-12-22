import { toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { revokeOAuthToken } from "./revokeOAuthToken";

const { warn, error } = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn() }));

vi.mock("@calcom/lib/logger", () => ({ default: { getSubLogger: () => ({ warn, error }) } }));
vi.mock("../../zoomvideo/lib/getZoomAppKeys", () => ({
  getZoomAppKeys: vi.fn().mockResolvedValue({ client_id: "id", client_secret: "secret" }),
}));

const fetchMock = vi.fn();

const call = (index = 0) => {
  const [url, init] = fetchMock.mock.calls[index];
  return { url, body: Object.fromEntries(init.body as URLSearchParams), headers: init.headers, init };
};

describe("revokeOAuthToken", () => {
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue(new Response("{}", { status: 200 }));
    warn.mockReset();
    error.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("revokes the Google refresh token", async () => {
    await revokeOAuthToken({
      id: 1,
      type: "google_calendar",
      key: { refresh_token: "r", access_token: "a" },
      encryptedKey: null,
    });

    expect(call().url).toBe("https://oauth2.googleapis.com/revoke");
    expect(call().body).toEqual({ token: "r" });
    expect(call().init.signal).toBeInstanceOf(AbortSignal);
  });

  it("falls back to the Google access token", async () => {
    await revokeOAuthToken({
      id: 1,
      type: "google_calendar",
      key: { access_token: "a" },
      encryptedKey: null,
    });

    expect(call().body).toEqual({ token: "a" });
  });

  it.each([
    [undefined, "accounts.zoho.com"],
    ["com", "accounts.zoho.com"],
    ["eu", "accounts.zoho.eu"],
    ["in", "accounts.zoho.in"],
    ["com.au", "accounts.zoho.com.au"],
    ["jp", "accounts.zoho.jp"],
    ["ca", "accounts.zohocloud.ca"],
  ])("revokes Zoho at the data centre %s", async (server_location, host) => {
    await revokeOAuthToken({
      id: 1,
      type: "zoho_calendar",
      key: { refresh_token: "r", server_location },
      encryptedKey: null,
    });

    expect(call().url).toBe(`https://${host}/oauth/v2/token/revoke`);
    expect(call().body).toEqual({ token: "r" });
  });

  it("sends nothing to an unknown Zoho data centre", async () => {
    await revokeOAuthToken({
      id: 1,
      type: "zoho_calendar",
      key: { refresh_token: "r", server_location: "in.evil.com" },
      encryptedKey: null,
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("revokes the Zoom access token with client authentication", async () => {
    await revokeOAuthToken({
      id: 1,
      type: "zoom_video",
      key: { access_token: "a", refresh_token: "r", expiry_date: Date.now() + 60_000 },
      encryptedKey: null,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(call().url).toBe("https://zoom.us/oauth/revoke");
    expect(call().body).toEqual({ token: "a" });
    expect(call().headers).toEqual({ Authorization: `Basic ${Buffer.from("id:secret").toString("base64")}` });
  });

  it("refreshes an expired Zoom token once before revoking", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "fresh" })));

    await revokeOAuthToken({
      id: 1,
      type: "zoom_video",
      key: { access_token: "a", refresh_token: "r", expiry_date: Date.now() - 1 },
      encryptedKey: null,
    });

    expect(call(0).url).toBe("https://zoom.us/oauth/token");
    expect(call(0).body).toEqual({ grant_type: "refresh_token", refresh_token: "r" });
    expect(call(1).url).toBe("https://zoom.us/oauth/revoke");
    expect(call(1).body).toEqual({ token: "fresh" });
    expect(call(1).init.signal).toBe(call(0).init.signal);
  });

  it("does nothing for a type without a provider revoke", async () => {
    await revokeOAuthToken({ id: 1, type: "google_video", key: {}, encryptedKey: null });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["an error status", () => Promise.resolve(new Response("sentinel-token", { status: 500 }))],
    ["a rejected request", () => Promise.reject(new Error("sentinel-token"))],
  ])("resolves and logs no token after %s", async (_name, respond) => {
    fetchMock.mockImplementation(respond);

    await expect(
      revokeOAuthToken({
        id: 7,
        type: "google_calendar",
        key: { refresh_token: "sentinel-token" },
        encryptedKey: null,
      })
    ).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("sentinel-token");
  });

  it("gives up on a hung request", async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        })
    );

    const result = revokeOAuthToken({
      id: 1,
      type: "google_calendar",
      key: { refresh_token: "r" },
      encryptedKey: null,
    });
    controller.abort();

    await expect(result).resolves.toBeUndefined();
    expect(timeout).toHaveBeenCalledWith(5000);
  });

  const storedEncrypted = () => {
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_K1", Buffer.alloc(32, 1).toString("base64"));
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_CURRENT", "K1");
    return {
      id: 1,
      type: "google_calendar",
      ...toStoredCredentialKey({
        type: "google_calendar",
        key: { refresh_token: "sentinel-token" },
      }),
    };
  };

  it("sends the decrypted token of an encrypted credential", async () => {
    await revokeOAuthToken(storedEncrypted());

    expect(call().body).toEqual({ token: "sentinel-token" });
  });

  it("swallows a decrypt failure without logging the token", async () => {
    const credential = storedEncrypted();
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_K1", Buffer.alloc(32, 2).toString("base64"));

    await expect(revokeOAuthToken(credential)).resolves.toBeUndefined();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify([...warn.mock.calls, ...error.mock.calls])).not.toContain("sentinel");
  });
});
