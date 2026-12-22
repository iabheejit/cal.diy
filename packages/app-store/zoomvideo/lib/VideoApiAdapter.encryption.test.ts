import prismaMock from "@calcom/testing/lib/__mocks__/prisma";
import { readCredentialKey, toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";
import type { CalendarEvent } from "@calcom/types/Calendar";
import type { CredentialPayload } from "@calcom/types/Credential";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ZoomVideoApiAdapter from "./VideoApiAdapter";

vi.mock("./getZoomAppKeys", () => ({
  getZoomAppKeys: vi.fn().mockResolvedValue({ client_id: "id", client_secret: "secret" }),
}));

const fetchMock = vi.fn();
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

const useKey = (byte: number) => {
  vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_K1", Buffer.alloc(32, byte).toString("base64"));
  vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_CURRENT", "K1");
};

const refreshCalls = () => fetchMock.mock.calls.filter(([url]) => url === "https://zoom.us/oauth/token");

const createEncrypted = async () => {
  const row = await prismaMock.credential.create({
    data: {
      type: "zoom_video",
      userId: 1,
      ...toStoredCredentialKey({
        type: "zoom_video",
        key: { access_token: "old", refresh_token: "old-refresh", expiry_date: 1 },
      }),
    },
  });
  return row as unknown as CredentialPayload;
};

const event = {
  title: "Meeting",
  startTime: "2030-01-01T10:00:00Z",
  endTime: "2030-01-01T10:30:00Z",
  organizer: { timeZone: "UTC" },
  attendees: [{ timeZone: "UTC" }],
} as unknown as CalendarEvent;

describe("Zoom with an encrypted credential", () => {
  beforeEach(() => {
    useKey(1);
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset().mockImplementation(async (url: string) => {
      if (url === "https://zoom.us/oauth/token") {
        return json({ access_token: "refreshed", refresh_token: "new-refresh", expires_in: 3600 });
      }
      if (url.includes("/users/me/settings")) return json({});
      return json({ id: 1, join_url: "https://zoom.us/j/1" });
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("refreshes with the decrypted token and writes both columns", async () => {
    const credential = await createEncrypted();

    await ZoomVideoApiAdapter(credential).createMeeting(event);

    const [, init] = fetchMock.mock.calls[0];
    expect(new URLSearchParams(init.body).get("refresh_token")).toBe("old-refresh");
    const stored = await prismaMock.credential.findUniqueOrThrow({ where: { id: credential.id } });
    expect(stored.key).toEqual({});
    expect(readCredentialKey(stored)).toMatchObject({ access_token: "refreshed" });
    expect(refreshCalls()).toHaveLength(1);
  });

  it("keeps the rotated refresh token when a later call rejects the access token", async () => {
    const credential = await createEncrypted();
    const answer = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/users/me/meetings")
        ? new Response(JSON.stringify({ code: 124, message: "Invalid access token" }), { status: 401 })
        : answer?.(url)
    );

    await expect(ZoomVideoApiAdapter(credential).createMeeting(event)).rejects.toThrow("Unexpected error");

    expect(refreshCalls()).toHaveLength(1);
    const stored = await prismaMock.credential.findUniqueOrThrow({ where: { id: credential.id } });
    expect(stored.key).toEqual({});
    const token = readCredentialKey(stored) as { refresh_token: string; expiry_date: number };
    expect(token.refresh_token).toBe("new-refresh");
    expect(token.expiry_date).toBeLessThan(Date.now());
  });

  it("builds without reading the key, and makes no request when it is unreadable", async () => {
    const credential = await createEncrypted();
    useKey(2);

    const adapter = ZoomVideoApiAdapter(credential);

    await expect(adapter.createMeeting(event)).rejects.toThrow("Unexpected error");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
