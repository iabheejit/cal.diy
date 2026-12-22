import { describe, expect, it, vi } from "vitest";

const { updateLocation, logCalls } = vi.hoisted(() => ({
  updateLocation: vi.fn(),
  logCalls: [] as unknown[][],
}));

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
vi.mock("@calcom/prisma", () => ({ prisma: {}, default: {} }));
vi.mock("@calcom/features/bookings/lib/EventManager", () => ({
  default: class {
    updateLocation = updateLocation;
  },
}));
vi.mock("@calcom/features/users/repositories/UserRepository", () => ({
  UserRepository: class {
    findByIdOrThrow = async () => ({ id: 1, name: "Host", metadata: null });
  },
}));
vi.mock("@calcom/app-store/delegationCredential", () => ({
  getUsersCredentialsIncludeServiceAccountKey: vi.fn().mockResolvedValue([]),
}));
vi.mock("@calcom/lib/buildCalEventFromBooking", () => ({
  buildCalEventFromBooking: vi.fn().mockResolvedValue({}),
}));
vi.mock("@calcom/i18n/server", () => ({ getTranslation: vi.fn().mockResolvedValue((key: string) => key) }));
vi.mock("@calcom/emails/email-manager", () => ({ sendLocationChangeEmailsAndSMS: vi.fn() }));

import { editLocationHandler } from "./editLocation.handler";

describe("editLocationHandler", () => {
  it.each([true, false])("logs no attendee or link when the update has success=%s", async (success) => {
    logCalls.length = 0;
    updateLocation.mockResolvedValue({
      results: [
        {
          type: "zoom_video",
          appName: "zoom",
          success,
          uid: "u",
          originalEvent: { attendees: [{ email: "SENTINEL_ATTENDEE@example.com" }] },
          updatedEvent: { password: "SENTINEL_PASSWORD" },
        },
      ],
      referencesToCreate: [],
    });

    // The booking is not saved here, so a successful update stops after the results are logged
    await editLocationHandler({
      ctx: { user: { id: 1, locale: "en" }, booking: { id: 1, userId: 1, location: "old" } },
      input: { newLocation: "New York", credentialId: null },
      actionSource: "WEBAPP",
    } as unknown as Parameters<typeof editLocationHandler>[0]).catch(() => undefined);

    expect(JSON.stringify(logCalls)).toContain("zoom_video");
    expect(JSON.stringify(logCalls)).not.toContain("SENTINEL");
  });
});
