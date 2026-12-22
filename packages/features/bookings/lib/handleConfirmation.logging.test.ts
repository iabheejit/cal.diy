import { describe, expect, it, vi } from "vitest";

const { create, logError } = vi.hoisted(() => ({ create: vi.fn(), logError: vi.fn() }));

vi.mock("@calcom/features/bookings/lib/EventManager", () => ({
  default: class {
    create = create;
  },
  placeholderCreatedEvent: { results: [], referencesToCreate: [] },
}));
vi.mock("@calcom/lib/tracing/factory", () => ({
  distributedTracing: { createSpan: vi.fn(), getTracingLogger: () => ({ error: logError }) },
}));

import { handleConfirmation } from "./handleConfirmation";

describe("handleConfirmation", () => {
  it("logs no attendee when every integration fails", async () => {
    const event = { attendees: [{ email: "SENTINEL_ATTENDEE@example.com" }] };
    create.mockResolvedValue({
      results: [
        {
          type: "google_calendar",
          appName: "google-calendar",
          success: false,
          uid: "u",
          originalEvent: event,
        },
      ],
      referencesToCreate: [],
    });

    // Only the logging before the emails is under test, so nothing after it is set up
    await handleConfirmation({
      user: { username: "host", credentials: [], destinationCalendar: null },
      evt: event,
      booking: { eventType: null },
      prisma: {},
      bookingId: 1,
      emailsEnabled: false,
    } as unknown as Parameters<typeof handleConfirmation>[0]).catch(() => undefined);

    expect(logError.mock.calls[0][0]).toBe("Booking host failed");
    expect(logError.mock.calls[0][1]).toContain("google_calendar");
    expect(JSON.stringify(logError.mock.calls)).not.toContain("SENTINEL");
  });
});
