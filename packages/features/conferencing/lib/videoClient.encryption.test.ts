import type { CredentialPayload } from "@calcom/types/Credential";
import { afterEach, describe, expect, it, vi } from "vitest";

const calVideoMeeting = vi.hoisted(() => ({
  type: "daily_video",
  id: "cal-video",
  password: "",
  url: "https://example.com/video",
}));

vi.mock("@calcom/app-store/getVideoAdapters", async () => {
  const { default: ZoomVideoApiAdapter } = await import("@calcom/app-store/zoomvideo/lib/VideoApiAdapter");
  return {
    getVideoAdapters: async ([credential]: CredentialPayload[]) => [
      credential.type === "zoom_video"
        ? ZoomVideoApiAdapter(credential)
        : { createMeeting: async () => calVideoMeeting },
    ],
  };
});
vi.mock("@calcom/app-store/dailyvideo/lib/getDailyAppKeys", () => ({
  getDailyAppKeys: vi.fn().mockResolvedValue({ api_key: "daily" }),
}));
vi.mock("@calcom/emails/integration-email-service", () => ({ sendBrokenIntegrationEmail: vi.fn() }));
vi.mock("@calcom/prisma", () => {
  const prisma = { app: { findUnique: async () => ({ enabled: true }) } };
  return { prisma, default: prisma };
});

import { createMeeting } from "./videoClient";

describe("createMeeting with an unreadable Zoom key", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("falls back to Cal Video", async () => {
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_K1", "");
    const credential = {
      id: 1,
      appId: "zoom",
      type: "zoom_video",
      userId: 1,
      key: {},
      encryptedKey: JSON.stringify({ ring: "CREDENTIALS", kid: "K1" }),
    } as unknown as CredentialPayload;
    const event = {
      title: "Meeting",
      startTime: "2030-01-01T10:00:00Z",
      endTime: "2030-01-01T10:30:00Z",
      organizer: { timeZone: "UTC" },
      attendees: [],
    } as unknown as Parameters<typeof createMeeting>[1];

    const result = await createMeeting(credential, event);

    expect(result.createdEvent).toEqual(calVideoMeeting);
  });
});
