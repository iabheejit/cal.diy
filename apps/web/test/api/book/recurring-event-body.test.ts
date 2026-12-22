import { createMocks } from "node-mocks-http";
import { describe, expect, it, vi } from "vitest";
import handler from "../../../pages/api/book/recurring-event";

const createBooking = vi.hoisted(() => vi.fn().mockResolvedValue([{ id: 1 }]));

vi.mock("@calcom/features/auth/lib/getServerSession", () => ({
  getServerSession: vi.fn().mockResolvedValue(null),
}));
vi.mock("@calcom/features/bookings/di/RecurringBookingService.container", () => ({
  getRecurringBookingService: () => ({ createBooking }),
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), wrapApiHandlerWithSentry: (f: unknown) => f }));

describe("/api/book/recurring-event body", () => {
  it.each([
    { name: "an empty array", body: [] },
    { name: "an object", body: { eventTypeId: 1 } },
    { name: "a missing body", body: undefined },
    { name: "an array of non objects", body: [null] },
  ])("answers 400 for $name without booking anything", async ({ body }) => {
    createBooking.mockClear();
    const { req, res } = createMocks({ method: "POST" });
    req.body = body;

    await handler(req as never, res as never);

    expect(res.statusCode).toBe(400);
    expect(createBooking).not.toHaveBeenCalled();
  });

  it("answers 400 when the occurrences name different event types", async () => {
    createBooking.mockClear();
    const { req, res } = createMocks({ method: "POST" });
    req.body = [{ eventTypeId: 1 }, { eventTypeId: 2 }];

    await handler(req as never, res as never);

    expect(res.statusCode).toBe(400);
    expect(createBooking).not.toHaveBeenCalled();
  });

  it("hands a consistent series to the booking service", async () => {
    createBooking.mockClear();
    const { req, res } = createMocks({ method: "POST" });
    req.body = [{ eventTypeId: 1 }, { eventTypeId: 1 }];

    await handler(req as never, res as never);

    expect(res.statusCode).toBe(200);
    expect(createBooking).toHaveBeenCalledTimes(1);
  });
});
