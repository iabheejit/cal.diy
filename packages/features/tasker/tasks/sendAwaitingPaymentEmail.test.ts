import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendAwaitingPaymentEmail } from "./sendAwaitingPaymentEmail";

const mocks = vi.hoisted(() => ({ getBooking: vi.fn(), sendEmail: vi.fn() }));

vi.mock("@calcom/prisma", () => ({ default: {}, prisma: {} }));
vi.mock("@calcom/app-store/stripepayment/lib/client", () => ({ createPaymentLink: () => "link" }));
vi.mock("@calcom/emails/email-manager", () => ({ sendAwaitingPaymentEmailAndSMS: mocks.sendEmail }));
vi.mock("@calcom/features/bookings/lib/payment/getBooking", () => ({ getBooking: mocks.getBooking }));
vi.mock("@calcom/features/bookings/repositories/PrismaBookingPaymentRepository", () => ({
  PrismaBookingPaymentRepository: class {
    findByIdForAwaitingPaymentEmail = async () => ({ uid: "p", success: false, amount: 1, currency: "usd" });
  },
}));

function withBooking(status: string, startsInMs: number) {
  mocks.getBooking.mockResolvedValue({
    booking: { status, paid: false, startTime: new Date(Date.now() + startsInMs) },
    evt: { attendees: [{ email: "booker@example.com", name: "Booker" }] },
    eventType: {},
  });
}

const run = () => sendAwaitingPaymentEmail(JSON.stringify({ bookingId: 1, paymentId: 2 }));

describe("sendAwaitingPaymentEmail", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it("emails the booker of an upcoming unpaid booking", async () => {
    withBooking("PENDING", 3_600_000);

    await run();

    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["CANCELLED", 3_600_000],
    ["REJECTED", 3_600_000],
    ["PENDING", -1000],
  ])("sends nothing for a %s booking starting in %s ms", async (status, startsInMs) => {
    withBooking(status, startsInMs);

    await run();

    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });
});
