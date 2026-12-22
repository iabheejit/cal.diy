import type { Params } from "app/_types";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const limiter = vi.hoisted(() => vi.fn());
vi.mock("@calcom/lib/rateLimit", () => ({ rateLimiter: () => limiter }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.5" }),
  cookies: async () => ({
    get: (name: string) => (name === "calcom.csrf_token" ? { value: "csrf" } : undefined),
    getAll: () => [],
    delete: vi.fn(),
  }),
}));
vi.mock("@calcom/features/auth/lib/getServerSession", () => ({
  getServerSession: vi.fn().mockResolvedValue({ user: { id: 42 } }),
}));
vi.mock("@calcom/web/lib/validateCsrfToken", () => ({ validateCsrfToken: vi.fn().mockResolvedValue(null) }));
vi.mock("@calcom/features/bookings/lib/handleCancelBooking", () => ({ default: vi.fn() }));
vi.mock("@calcom/features/auth/lib/passwordResetRequest", () => ({ passwordResetRequest: vi.fn() }));
vi.mock("@calcom/features/flags/features.repository", () => ({ FeaturesRepository: vi.fn() }));
vi.mock("@calcom/lib/server/checkCfTurnstileToken", () => ({ checkCfTurnstileToken: vi.fn() }));
vi.mock("@calcom/prisma", () => ({ prisma: {}, default: {} }));
vi.mock("./auth/signup/handlers/calcomSignupHandler", () => ({ default: vi.fn() }));
vi.mock("./auth/signup/handlers/selfHostedHandler", () => ({ default: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), wrapApiHandlerWithSentry: (f: unknown) => f }));

type Route = {
  name: string;
  load: () => Promise<{ POST: (req: NextRequest, ctx: { params: Promise<Params> }) => Promise<Response> }>;
  body: object;
  identifierPrefix: string;
  type: "core" | "common";
};

// Every app-router route that calls the limiter. If one of them stops calling it, or stops mapping the
// error to 429 (a bare HttpError escaping a handler becomes a 500), its row here fails.
const routes: Route[] = [
  {
    name: "signup",
    load: () => import("./auth/signup/route"),
    body: { email: "a@example.com", username: "a", password: "Password123!" },
    identifierPrefix: "api:signup:",
    type: "core",
  },
  {
    name: "forgot-password",
    load: () => import("./auth/forgot-password/route"),
    body: { email: "a@example.com" },
    identifierPrefix: "forgotPassword:",
    type: "core",
  },
  {
    name: "reset-password",
    load: () => import("./auth/reset-password/route"),
    body: { csrfToken: "csrf", password: "Password123!Aa", requestId: "r1" },
    identifierPrefix: "api:reset-password:",
    type: "core",
  },
  {
    name: "cancel (signed in)",
    load: () => import("./cancel/route"),
    body: { uid: "booking-uid", csrfToken: "c".repeat(64) },
    identifierPrefix: "api:cancel-user:42",
    type: "core",
  },
  {
    name: "totp setup",
    load: () => import("./auth/two-factor/totp/setup/route"),
    body: { password: "x" },
    identifierPrefix: "api:totp-setup:42",
    type: "core",
  },
  {
    name: "totp enable",
    load: () => import("./auth/two-factor/totp/enable/route"),
    body: { code: "123456" },
    identifierPrefix: "api:totp-enable:42",
    type: "core",
  },
  {
    name: "totp disable",
    load: () => import("./auth/two-factor/totp/disable/route"),
    body: { password: "x" },
    identifierPrefix: "api:totp-disable:42",
    type: "core",
  },
];

function postRequest(body: object) {
  return new NextRequest("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": "203.0.113.5" },
    body: JSON.stringify(body),
  });
}

describe.each(routes)("$name when rate limited", ({ load, body, identifierPrefix, type }) => {
  beforeEach(() => {
    limiter.mockReset();
    limiter.mockResolvedValue({ success: false, limit: 10, remaining: 0, reset: Date.now() + 30_000 });
  });

  it("answers 429 with the wait time, not 500", async () => {
    const { POST } = await load();
    const response = await POST(postRequest(body), { params: Promise.resolve({}) });

    expect(response.status).toBe(429);
    expect((await response.json()).message).toMatch(/^Rate limit exceeded\. Try again in \d+ seconds\.$/);
  });

  it(`checks the ${type} limit under ${identifierPrefix} without raw IPs or emails`, async () => {
    const { POST } = await load();
    await POST(postRequest(body), { params: Promise.resolve({}) });

    expect(limiter).toHaveBeenCalledTimes(1);
    const { rateLimitingType, identifier } = limiter.mock.calls[0][0];
    expect(rateLimitingType).toBe(type);
    expect(identifier.startsWith(identifierPrefix)).toBe(true);
    expect(identifier).not.toContain("203.0.113.5");
    expect(identifier).not.toContain("a@example.com");
  });
});

describe("cancel when signed out", () => {
  it("is limited per hashed IP and answers 429", async () => {
    const { getServerSession } = await import("@calcom/features/auth/lib/getServerSession");
    vi.mocked(getServerSession).mockResolvedValueOnce(null);
    limiter.mockReset();
    limiter.mockResolvedValue({ success: false, limit: 10, remaining: 0, reset: Date.now() + 30_000 });

    const { POST } = await import("./cancel/route");
    const response = await POST(postRequest({ uid: "booking-uid", csrfToken: "c".repeat(64) }), {
      params: Promise.resolve({}),
    });

    expect(response.status).toBe(429);
    const { identifier } = limiter.mock.calls[0][0];
    expect(identifier.startsWith("api:cancel-ip:")).toBe(true);
    expect(identifier).not.toContain("203.0.113.5");
  });
});
