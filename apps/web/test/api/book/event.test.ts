import { createMocks } from "node-mocks-http";
import { expect, it, vi } from "vitest";
import handler from "../../../pages/api/book/event";

const createBooking = vi.hoisted(() => vi.fn().mockResolvedValue({ id: 1 }));

vi.mock("@calcom/features/auth/lib/getServerSession", () => ({
  getServerSession: vi.fn().mockResolvedValue(null),
}));
vi.mock("@calcom/features/bookings/di/RegularBookingService.container", () => ({
  getRegularBookingService: () => ({ createBooking }),
}));
vi.mock("@calcom/features/bot-detection", () => ({
  BotDetectionService: vi.fn().mockImplementation(function () {
    return { checkBotDetection: vi.fn().mockResolvedValue(undefined) };
  }),
}));
vi.mock("@calcom/features/eventtypes/repositories/eventTypeRepository", () => ({
  EventTypeRepository: vi.fn(),
}));
vi.mock("@calcom/features/flags/features.repository", () => ({ FeaturesRepository: vi.fn() }));
vi.mock("@calcom/prisma", () => ({ prisma: {}, default: {} }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), wrapApiHandlerWithSentry: (f: unknown) => f }));

it("drops the recurring fields that would switch off the availability check", async () => {
  const { req, res } = createMocks({
    method: "POST",
    body: {
      eventTypeId: 1,
      recurringEventId: "series",
      allRecurringDates: [],
      isFirstRecurringSlot: false,
      numSlotsToCheckForAvailability: 0,
      currentRecurringIndex: 3,
    },
  });

  await handler(req as never, res as never);

  expect(res.statusCode).toBe(200);
  expect(createBooking.mock.calls[0][0].bookingData).toEqual({
    eventTypeId: 1,
    recurringEventId: "series",
    creationSource: "WEBAPP",
  });
});

it("passes an empty booking to validation when the request has no body", async () => {
  createBooking.mockClear();
  const { req, res } = createMocks({ method: "POST" });
  req.body = undefined;

  await handler(req as never, res as never);

  expect(res.statusCode).toBe(200);
  expect(createBooking.mock.calls[0][0].bookingData).toEqual({ creationSource: "WEBAPP" });
});
