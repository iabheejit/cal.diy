import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { warn } = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock("./logger", () => ({ default: { getSubLogger: () => ({ warn, error: vi.fn() }) } }));

import { checkRateLimitAndThrowError } from "./checkRateLimitAndThrowError";
import { clearInProcessRateLimitStore } from "./inProcessRateLimiter";
import { logRateLimitRejection, resetRateLimitRejectionLogForTests } from "./logRateLimitRejection";

const HASH_A = "a".repeat(32);
const HASH_B = "0123456789abcdef".repeat(2);

describe("logRateLimitRejection", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("UNKEY_ROOT_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_IS_E2E", "");
    warn.mockClear();
    resetRateLimitRejectionLogForTests();
    clearInProcessRateLimitStore();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("logs the limit name without the hashed subject", () => {
    logRateLimitRejection(`login:${HASH_A}:${HASH_B}`, "core");
    logRateLimitRejection(`slots:getSchedule:${HASH_A}`, "common");
    logRateLimitRejection("api:cancel-user:42", "core");
    logRateLimitRejection(`${HASH_A}@example.com`, "core");

    expect(warn.mock.calls.map(([, details]) => details.limitName)).toEqual([
      "login",
      "slots:getSchedule",
      "api:cancel-user",
      "unnamed",
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(HASH_A);
  });

  it("writes one line per limit per minute and counts what it held back", () => {
    logRateLimitRejection(`createBooking:${HASH_A}`, "core");
    logRateLimitRejection(`createBooking:${HASH_B}`, "core");
    logRateLimitRejection(`createBooking:${HASH_A}`, "core");
    expect(warn).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60_000);
    logRateLimitRejection(`createBooking:${HASH_A}`, "core");
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenLastCalledWith("Rate limit exceeded", {
      limitName: "createBooking",
      rateLimitingType: "core",
      rejectedSinceLastLog: 3,
    });
  });

  it("logs from checkRateLimitAndThrowError only when a call is rejected", async () => {
    const identifier = `createBooking:${HASH_A}`;
    const rejectionLines = () => warn.mock.calls.filter(([message]) => message === "Rate limit exceeded");

    for (let i = 0; i < 10; i++) await checkRateLimitAndThrowError({ identifier });
    expect(rejectionLines()).toHaveLength(0);

    await expect(checkRateLimitAndThrowError({ identifier })).rejects.toMatchObject({ statusCode: 429 });
    expect(rejectionLines()).toHaveLength(1);
  });
});
