import { EmailNotSentError } from "@calcom/emails/lib/deliverOrThrow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendPendingBookingReminders } from "./sendPendingBookingReminders";

const mocks = vi.hoisted(() => {
  const reminders: { id: number; bookingId: number; elapsedMinutes: number }[] = [];
  return { reminders, findBookings: vi.fn(), sendEmail: vi.fn() };
});

vi.mock("@calcom/prisma", () => ({
  default: { booking: { findMany: mocks.findBookings } },
  bookingMinimalSelect: {},
}));
vi.mock("@calcom/emails/email-manager", () => ({ sendOrganizerRequestReminderEmail: mocks.sendEmail }));
vi.mock("@calcom/i18n/server", () => ({ getTranslation: async () => (key: string) => key }));
vi.mock("@calcom/features/bookings/lib/getCalEventResponses", () => ({ getCalEventResponses: () => ({}) }));
vi.mock("@calcom/features/bookings/repositories/ReminderMailRepository", () => ({
  ReminderMailRepository: class {
    async findRemindedBookingIds({ minElapsedMinutes }: { minElapsedMinutes: number }) {
      return new Set(
        mocks.reminders.filter((r) => r.elapsedMinutes >= minElapsedMinutes).map((r) => r.bookingId)
      );
    }
    async claimPendingBookingReminder(claim: { bookingId: number; elapsedMinutes: number }) {
      const id = mocks.reminders.length + 1;
      mocks.reminders.push({ id, ...claim });
      return id;
    }
    async delete(id: number) {
      mocks.reminders.splice(
        mocks.reminders.findIndex((r) => r.id === id),
        1
      );
    }
  },
}));

const HOUR = 60 * 60 * 1000;

function booking(id: number, ageHours: number) {
  return {
    id,
    uid: `uid-${id}`,
    title: "Intro call",
    createdAt: new Date(Date.now() - ageHours * HOUR),
    startTime: new Date(Date.now() + 24 * HOUR),
    endTime: new Date(Date.now() + 25 * HOUR),
    attendees: [],
    user: { id: 1, email: "organizer@example.com", name: "Organizer", timeZone: "UTC", locale: "en" },
    eventType: null,
  };
}

function withBookings(...bookings: ReturnType<typeof booking>[]) {
  mocks.findBookings.mockImplementation(async ({ where }) =>
    bookings.filter((b) => b.createdAt <= where.createdAt.lte)
  );
}

describe("sendPendingBookingReminders", () => {
  beforeEach(() => {
    mocks.reminders.length = 0;
    mocks.findBookings.mockReset();
    mocks.sendEmail.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("sends one email for a booking that is past all three intervals, and none on the next run", async () => {
    withBookings(booking(1, 50));

    await expect(sendPendingBookingReminders()).resolves.toEqual({
      notificationsSent: 1,
      undelivered: 0,
      failed: 0,
    });
    await expect(sendPendingBookingReminders()).resolves.toEqual({
      notificationsSent: 0,
      undelivered: 0,
      failed: 0,
    });

    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
  });

  it("releases the claim when sending fails and still handles the next booking", async () => {
    withBookings(booking(1, 50), booking(2, 50));
    mocks.sendEmail.mockRejectedValueOnce(new EmailNotSentError({ code: "ESOCKET", syscall: "connect" }));

    await expect(sendPendingBookingReminders()).resolves.toEqual({
      notificationsSent: 1,
      undelivered: 0,
      failed: 1,
    });
    expect(mocks.reminders.map((r) => r.bookingId)).toEqual([2]);

    await expect(sendPendingBookingReminders()).resolves.toEqual({
      notificationsSent: 1,
      undelivered: 0,
      failed: 0,
    });
    expect(mocks.reminders.map((r) => r.bookingId).sort()).toEqual([1, 2]);
  });

  it.each([
    ["a permanent refusal", { code: "EENVELOPE", responseCode: 550 }],
    ["a timeout after the message was handed over", { code: "ETIMEDOUT" }],
    ["a connection dropped mid-send", { code: "ECONNECTION" }],
  ])("does not send again after %s", async (_name, cause) => {
    withBookings(booking(1, 50));
    mocks.sendEmail.mockRejectedValue(new EmailNotSentError(cause));

    await expect(sendPendingBookingReminders()).resolves.toEqual({
      notificationsSent: 0,
      undelivered: 1,
      failed: 0,
    });
    await expect(sendPendingBookingReminders()).resolves.toEqual({
      notificationsSent: 0,
      undelivered: 0,
      failed: 0,
    });

    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a temporary refusal", { code: "EENVELOPE", responseCode: 451 }],
    ["a refused login", { code: "EAUTH", responseCode: 535 }],
    ["a name lookup failure", { code: "EDNS" }],
    ["a connection timeout", { code: "ETIMEDOUT", message: "Connection timeout" }],
  ])("tries again after %s", async (_name, cause) => {
    withBookings(booking(1, 50));
    mocks.sendEmail.mockRejectedValueOnce(new EmailNotSentError(cause));

    await expect(sendPendingBookingReminders()).resolves.toMatchObject({ failed: 1 });
    await expect(sendPendingBookingReminders()).resolves.toMatchObject({ notificationsSent: 1 });
  });

  it.each([
    "EMAILS_DISABLED",
    "UNDELIVERABLE_ADDRESS",
  ])("does not retry an email refused with %s", async (code) => {
    withBookings(booking(1, 4));
    mocks.sendEmail.mockRejectedValue(new EmailNotSentError({ code }));

    await expect(sendPendingBookingReminders()).resolves.toEqual({
      notificationsSent: 0,
      undelivered: 0,
      failed: 0,
    });
    await sendPendingBookingReminders();

    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
  });
});
