import process from "node:process";
import { clearInProcessRateLimitStore } from "@calcom/lib/inProcessRateLimiter";
import { createMocks } from "node-mocks-http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@calcom/features/auth/lib/getServerSession", () => ({
  getServerSession: vi.fn().mockResolvedValue(null),
}));
vi.mock("@calcom/features/bookings/di/RegularBookingService.container", () => ({
  getRegularBookingService: () => ({ createBooking: vi.fn().mockResolvedValue({ id: 1 }) }),
}));
vi.mock("@calcom/features/bookings/di/RecurringBookingService.container", () => ({
  getRecurringBookingService: () => ({ createBooking: vi.fn().mockResolvedValue([{ id: 1 }]) }),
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

const routes = [
  {
    name: "/api/book/event",
    load: async () => (await import("../../../pages/api/book/event")).default,
    body: { eventTypeId: 1 },
  },
  {
    name: "/api/book/recurring-event",
    load: async () => (await import("../../../pages/api/book/recurring-event")).default,
    body: [{ eventTypeId: 1 }],
  },
];

async function post(
  handler: Awaited<ReturnType<(typeof routes)[number]["load"]>>,
  body: object,
  ip?: string
) {
  const { req, res } = createMocks({
    method: "POST",
    body: body as Record<string, unknown>,
    headers: ip ? { "x-real-ip": ip } : {},
  });
  await handler(req as never, res as never);
  return res;
}

describe.each(routes)("$name rate limit", ({ load, body }) => {
  beforeEach(() => {
    vi.stubEnv("UNKEY_ROOT_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_IS_E2E", "");
    clearInProcessRateLimitStore();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows 10 calls per minute per IP and answers 429 on call 11", async () => {
    const handler = await load();
    for (let i = 0; i < 10; i++) {
      expect((await post(handler, body, "203.0.113.5")).statusCode).toBe(200);
    }
    const limited = await post(handler, body, "203.0.113.5");
    expect(limited.statusCode).toBe(429);
    expect(limited._getJSONData().message).toMatch(/^Rate limit exceeded\. Try again in \d+ seconds\.$/);
  });

  it("still serves a second network", async () => {
    const handler = await load();
    for (let i = 0; i < 11; i++) await post(handler, body, "203.0.113.5");
    expect((await post(handler, body, "198.51.100.9")).statusCode).toBe(200);
  });

  it("skips the per-IP limit when x-real-ip is missing instead of sharing one bucket", async () => {
    const handler = await load();
    for (let i = 0; i < 15; i++) {
      expect((await post(handler, body)).statusCode).toBe(200);
    }
  });
});
