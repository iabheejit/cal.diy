import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkRateLimitAndThrowError } from "./checkRateLimitAndThrowError";
import { clearInProcessRateLimitStore, getInProcessRateLimitSize } from "./inProcessRateLimiter";
import { rateLimiter } from "./rateLimit";

vi.mock("@unkey/ratelimit", () => ({
  Ratelimit: vi.fn().mockImplementation(function () {
    return { limit: vi.fn().mockResolvedValue({ success: true, limit: 1, remaining: 1, reset: 1 }) };
  }),
}));

describe("rateLimiter without UNKEY_ROOT_KEY", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    vi.stubEnv("UNKEY_ROOT_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_IS_E2E", "");
    vi.stubEnv("IP_BANLIST", "");
    clearInProcessRateLimitStore();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("enforces core at 10 per 60 seconds", async () => {
    const limit = rateLimiter();
    const results = [];
    for (let i = 0; i < 11; i++) results.push(await limit({ identifier: "user-1" }));
    expect(results.slice(0, 10).every((r) => r.success)).toBe(true);
    expect(results[10].success).toBe(false);
    expect(results[10].reset).toBe(Date.now() + 60_000);
  });

  it("enforces common at 200 per 60 seconds", async () => {
    const limit = rateLimiter();
    for (let i = 0; i < 200; i++) {
      expect((await limit({ rateLimitingType: "common", identifier: "u" })).success).toBe(true);
    }
    expect((await limit({ rateLimitingType: "common", identifier: "u" })).success).toBe(false);
  });

  it("shares state between separate rateLimiter() calls", async () => {
    for (let i = 0; i < 10; i++) await rateLimiter()({ identifier: "user-2" });
    expect((await rateLimiter()({ identifier: "user-2" })).success).toBe(false);
  });

  it("resets after the window", async () => {
    for (let i = 0; i < 11; i++) await rateLimiter()({ identifier: "user-3" });
    vi.advanceTimersByTime(60_000);
    expect((await rateLimiter()({ identifier: "user-3" })).success).toBe(true);
  });

  it("does not enforce the sms types, which would lock accounts on identifiers that name none", async () => {
    for (let i = 0; i < 300; i++) {
      expect(
        (await rateLimiter()({ rateLimitingType: "sms", identifier: "handleSendingSMS:org-user-1" })).success
      ).toBe(true);
      expect(
        (await rateLimiter()({ rateLimitingType: "smsMonth", identifier: "handleSendingSMS:org-user-1" }))
          .success
      ).toBe(true);
    }
  });

  it("is off when NEXT_PUBLIC_IS_E2E is 1 and on otherwise", async () => {
    vi.stubEnv("NEXT_PUBLIC_IS_E2E", "1");
    for (let i = 0; i < 50; i++) {
      expect((await rateLimiter()({ identifier: "e2e" })).success).toBe(true);
    }
    vi.stubEnv("NEXT_PUBLIC_IS_E2E", "");
    clearInProcessRateLimitStore();
    for (let i = 0; i < 10; i++) await rateLimiter()({ identifier: "e2e" });
    expect((await rateLimiter()({ identifier: "e2e" })).success).toBe(false);
  });

  it("throws a 429 HttpError with seconds to wait through checkRateLimitAndThrowError", async () => {
    for (let i = 0; i < 10; i++) await checkRateLimitAndThrowError({ identifier: "user-4" });
    vi.advanceTimersByTime(20_000);
    await expect(checkRateLimitAndThrowError({ identifier: "user-4" })).rejects.toMatchObject({
      statusCode: 429,
      message: "Rate limit exceeded. Try again in 40 seconds.",
    });
  });
});

describe("rateLimiter with UNKEY_ROOT_KEY", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses Unkey and does not count in process, even with the E2E flag set", async () => {
    vi.stubEnv("UNKEY_ROOT_KEY", "unkey_test");
    vi.stubEnv("NEXT_PUBLIC_IS_E2E", "1");
    clearInProcessRateLimitStore();
    for (let i = 0; i < 20; i++) {
      expect((await rateLimiter()({ identifier: "unkey-user" })).success).toBe(true);
    }
    const { Ratelimit } = await import("@unkey/ratelimit");
    expect(Ratelimit).toHaveBeenCalled();
    expect(getInProcessRateLimitSize()).toBe(0);
  });

  it("gives Unkey the limits it had before the in-process limiter was added", async () => {
    vi.stubEnv("UNKEY_ROOT_KEY", "unkey_test");
    const { Ratelimit } = await import("@unkey/ratelimit");
    vi.mocked(Ratelimit).mockClear();
    rateLimiter();
    const configured = vi
      .mocked(Ratelimit)
      .mock.calls.map(([{ namespace, limit, duration }]) => [namespace, limit, duration]);
    expect(configured).toEqual([
      ["core", 10, "60s"],
      ["instantMeeting", 1, "10m"],
      ["common", 200, "60s"],
      ["forcedSlowMode", 1, "30s"],
      ["api", 30, "60s"],
      ["ai", 20, "1d"],
      ["sms", 50, "5m"],
      ["smsMonth", 250, "30d"],
    ]);
  });
});
