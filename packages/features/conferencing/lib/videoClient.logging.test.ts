import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  logCalls: [] as unknown[][],
  updateMeeting: vi.fn(),
  createMeeting: vi.fn(),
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
vi.mock("@calcom/app-store/getVideoAdapters", () => ({
  getVideoAdapters: async () => [{ updateMeeting: mocks.updateMeeting, createMeeting: mocks.createMeeting }],
}));
vi.mock("@calcom/app-store/dailyvideo/lib/getDailyAppKeys", () => ({ getDailyAppKeys: vi.fn() }));
vi.mock("@calcom/emails/integration-email-service", () => ({ sendBrokenIntegrationEmail: vi.fn() }));
vi.mock("@calcom/prisma", () => {
  const prisma = { app: { findUnique: async () => ({ enabled: true }) } };
  return { prisma, default: prisma };
});

import { createMeeting, updateMeeting } from "./videoClient";

const credential = {
  id: 1,
  appId: "zoom",
  appName: "Zoom",
  type: "zoom_video",
  userId: 1,
  user: { email: "host@example.com" },
  teamId: null,
  key: { access_token: "SENTINEL_ACCESS", refresh_token: "SENTINEL_REFRESH" },
  encryptedKey: "SENTINEL_ENCRYPTED",
  invalid: false,
  delegationCredentialId: null,
};

const calEvent = {
  type: "meeting",
  title: "Meeting",
  startTime: "2030-01-01T10:00:00Z",
  endTime: "2030-01-01T10:30:00Z",
  attendees: [{ email: "SENTINEL_ATTENDEE@example.com" }],
} as unknown as Parameters<typeof updateMeeting>[1];

const bookingRef = {
  type: "zoom_video",
  uid: "123",
  meetingPassword: "SENTINEL_PASSWORD",
  meetingUrl: "https://example.com/j/SENTINEL_URL",
};

describe("updateMeeting logging", () => {
  it.each([
    ["rejects", () => Promise.reject(new Error("provider failed"))],
    ["returns nothing", () => Promise.resolve(undefined)],
  ])("logs no secret or attendee when the adapter %s", async (_name, result) => {
    mocks.logCalls.length = 0;
    mocks.updateMeeting.mockImplementation(result);

    await updateMeeting(credential, calEvent, bookingRef);

    expect(mocks.logCalls.length).toBeGreaterThan(0);
    expect(JSON.stringify(mocks.logCalls)).not.toContain("SENTINEL");
  });
});

describe("createMeeting logging", () => {
  it("logs no meeting password, URL or attendee when it succeeds", async () => {
    mocks.logCalls.length = 0;
    mocks.createMeeting.mockResolvedValue({
      type: "zoom_video",
      id: "123",
      password: "SENTINEL_PASSWORD",
      url: "https://example.com/j/SENTINEL_URL",
    });

    const result = await createMeeting(credential, calEvent);

    expect(result.success).toBe(true);
    expect(mocks.logCalls.length).toBeGreaterThan(0);
    expect(JSON.stringify(mocks.logCalls)).not.toContain("SENTINEL");
  });
});
