import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkIpRateLimitAndThrowError } from "./checkIpRateLimitAndThrowError";
import { checkRateLimitAndThrowError } from "./checkRateLimitAndThrowError";

vi.mock("./checkRateLimitAndThrowError", () => ({
  checkRateLimitAndThrowError: vi.fn().mockResolvedValue({ success: true }),
}));

const hasher = vi.hoisted(() => ({ hash: vi.fn((value: string) => `h(${value})`) }));
vi.mock("./server/PiiHasher", () => ({ piiHasher: hasher }));

describe("checkIpRateLimitAndThrowError", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keys on the hashed x-real-ip", async () => {
    await checkIpRateLimitAndThrowError({
      request: { headers: { "x-real-ip": "203.0.113.5" } },
      identifierPrefix: "createBooking",
    });
    expect(checkRateLimitAndThrowError).toHaveBeenCalledWith({
      rateLimitingType: "core",
      identifier: "createBooking:h(203.0.113.5)",
    });
  });

  it("passes the limit type through", async () => {
    await checkIpRateLimitAndThrowError({
      request: { headers: { "x-real-ip": "203.0.113.5" } },
      identifierPrefix: "slots:getSchedule",
      rateLimitingType: "common",
    });
    expect(checkRateLimitAndThrowError).toHaveBeenCalledWith(
      expect.objectContaining({ rateLimitingType: "common" })
    );
  });

  it("skips the check, without a shared bucket, when there is no usable client IP", async () => {
    const result = await checkIpRateLimitAndThrowError({ request: { headers: {} }, identifierPrefix: "x" });
    expect(result).toBeNull();
    expect(checkRateLimitAndThrowError).not.toHaveBeenCalled();
  });

  it("uses the fallback identifier when there is no usable client IP", async () => {
    await checkIpRateLimitAndThrowError({
      request: { headers: {} },
      identifierPrefix: "forgotPassword",
      fallbackIdentifier: "hashed-email",
    });
    expect(checkRateLimitAndThrowError).toHaveBeenCalledWith({
      rateLimitingType: "core",
      identifier: "forgotPassword:hashed-email",
    });
  });

  it("propagates the 429 from the limiter", async () => {
    vi.mocked(checkRateLimitAndThrowError).mockRejectedValueOnce(new Error("limited"));
    await expect(
      checkIpRateLimitAndThrowError({
        request: { headers: { "x-real-ip": "203.0.113.5" } },
        identifierPrefix: "x",
      })
    ).rejects.toThrow("limited");
  });
});
