import {
  createBookingScenario,
  getBooker,
  getDate,
  getGoogleCalendarCredential,
  getOrganizer,
  getScenarioData,
  mockCalendarToHaveNoBusySlots,
  mockSuccessfulVideoMeetingCreation,
  TestData,
} from "@calcom/testing/lib/bookingScenario/bookingScenario";
import process from "node:process";
import { verifyCodeUnAuthenticated } from "@calcom/features/auth/lib/verifyCodeUnAuthenticated";
import { getRecurringBookingService } from "@calcom/features/bookings/di/RecurringBookingService.container";
import { clearInProcessRateLimitStore } from "@calcom/lib/inProcessRateLimiter";
import { getMockRequestDataForBooking } from "@calcom/testing/lib/bookingScenario/getMockRequestDataForBooking";
import { setupAndTeardown } from "@calcom/testing/lib/bookingScenario/setupAndTeardown";
import { test } from "@calcom/testing/lib/fixtures/fixtures";
import { v4 as uuidv4 } from "uuid";
import { describe, expect, vi } from "vitest";

// Only the code check is stubbed; the per-email rate limiter that the series must not exhaust is real.
vi.mock("@calcom/lib/totp", () => ({ totpRawCheck: () => true }));

const OPEN_EVENT_TYPE_ID = 2;
const DAY_IN_MS = 1000 * 60 * 60 * 24;
const timeout = process.env.CI ? 5000 : 30000;

async function createSeries({
  requiresBookerEmailVerification,
  withOpenEventType = false,
}: {
  requiresBookerEmailVerification: boolean;
  withOpenEventType?: boolean;
}) {
  const booker = getBooker({ email: "booker@example.com", name: "Booker" });
  const organizer = getOrganizer({
    name: "Organizer",
    email: "organizer@example.com",
    id: 101,
    schedules: [TestData.schedules.IstWorkHours],
    credentials: [getGoogleCalendarCredential()],
    selectedCalendars: [TestData.selectedCalendars.google],
    destinationCalendar: { integration: "google_calendar", externalId: "organizer@google-calendar.com" },
  });
  const plus1DateString = getDate({ dateIncrement: 1 }).dateString;

  await createBookingScenario(
    getScenarioData({
      eventTypes: [
        {
          id: 1,
          slotInterval: 30,
          length: 30,
          recurringEvent: { freq: 2, count: 12, interval: 1 },
          requiresBookerEmailVerification,
          users: [{ id: 101 }],
        },
        ...(withOpenEventType
          ? [{ id: OPEN_EVENT_TYPE_ID, slotInterval: 30, length: 30, users: [{ id: 101 }] }]
          : []),
      ],
      organizer,
      apps: [TestData.apps["google-calendar"], TestData.apps["daily-video"]],
    })
  );
  mockSuccessfulVideoMeetingCreation({
    metadataLookupKey: "dailyvideo",
    videoMeetingData: { id: "MOCK_ID", password: "MOCK_PASS", url: "http://mock-dailyvideo.example.com/m" },
  });
  await mockCalendarToHaveNoBusySlots("googlecalendar", {
    create: { id: "MOCKED_GOOGLE_CALENDAR_EVENT_ID", iCalUID: "MOCKED_GOOGLE_CALENDAR_ICS_ID" },
  });

  const mockBookingData = getMockRequestDataForBooking({
    data: {
      eventTypeId: 1,
      start: `${plus1DateString}T04:00:00.000Z`,
      end: `${plus1DateString}T04:30:00.000Z`,
      recurringEventId: uuidv4(),
      recurringCount: 12,
      verificationCode: "123456",
      responses: {
        email: booker.email,
        name: booker.name,
        location: { optionValue: "", value: "integrations:daily" },
      },
    },
  });
  const bookingData = Array.from({ length: 12 }, (_unused, index) => ({
    ...mockBookingData,
    start: new Date(new Date(mockBookingData.start).getTime() + index * DAY_IN_MS).toISOString(),
    end: new Date(new Date(mockBookingData.end).getTime() + index * DAY_IN_MS).toISOString(),
  }));

  return { booker, bookingData };
}

describe("RecurringBookingService with booker email verification", () => {
  setupAndTeardown();

  test(
    "books every occurrence of a 12 week series when the code was already used once in the dialog",
    async () => {
      clearInProcessRateLimitStore();
      const { booker, bookingData } = await createSeries({ requiresBookerEmailVerification: true });
      // The booker dialog verifies the code once before submitting the booking.
      await verifyCodeUnAuthenticated(booker.email, "123456");

      const created = await getRecurringBookingService().createBooking({
        bookingData,
        bookingMeta: { userId: -1 },
        creationSource: "WEBAPP",
      });

      expect(created).toHaveLength(12);
    },
    timeout
  );

  test(
    "still creates all occurrences when verification is not required",
    async () => {
      clearInProcessRateLimitStore();
      const { bookingData } = await createSeries({ requiresBookerEmailVerification: false });

      const created = await getRecurringBookingService().createBooking({
        bookingData,
        bookingMeta: { userId: -1 },
        creationSource: "WEBAPP",
      });

      expect(created).toHaveLength(12);
    },
    timeout
  );

  test(
    "does not let an occurrence for another email reuse the verification of the first",
    async () => {
      clearInProcessRateLimitStore();
      const { bookingData } = await createSeries({ requiresBookerEmailVerification: true });
      const otherEmail = "someone-else@example.com";
      const tampered = bookingData.map((data, index) =>
        index === 1 ? { ...data, responses: { ...data.responses, email: otherEmail } } : data
      );
      const verify = vi.fn();
      vi.spyOn(await import("@calcom/lib/totp"), "totpRawCheck").mockImplementation((...args) => {
        verify(...args);
        return true;
      });

      await getRecurringBookingService().createBooking({
        bookingData: tampered,
        bookingMeta: { userId: -1 },
        creationSource: "WEBAPP",
      });

      // First occurrence and the occurrence for the other email are each verified; the rest are not.
      expect(verify.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(verify.mock.calls.length).toBeLessThan(12);
    },
    timeout
  );

  test.each([
    { name: "no code", verificationCode: undefined, error: "email_verification_required" },
    { name: "a wrong code", verificationCode: "000000", error: "invalid_verification_code" },
  ])(
    "refuses an event type that needs verification with $name after a booking on one that does not",
    async ({ verificationCode, error }) => {
      clearInProcessRateLimitStore();
      const { bookingData } = await createSeries({
        requiresBookerEmailVerification: true,
        withOpenEventType: true,
      });
      vi.spyOn(await import("@calcom/lib/totp"), "totpRawCheck").mockImplementation(
        (code) => code === "123456"
      );
      const [open, guarded] = bookingData;

      await expect(
        getRecurringBookingService().createBooking({
          bookingData: [
            { ...open, eventTypeId: OPEN_EVENT_TYPE_ID, verificationCode: undefined },
            { ...guarded, verificationCode },
          ],
          bookingMeta: { userId: -1 },
          creationSource: "WEBAPP",
        })
      ).rejects.toThrow(error);
    },
    timeout
  );
});
