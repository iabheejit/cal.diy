import { beforeEach, describe, expect, it, vi } from "vitest";
import { verifyCodeUnAuthenticated } from "./verifyCodeUnAuthenticated";

const ipLimit = vi.hoisted(() => vi.fn());
const emailLimit = vi.hoisted(() => vi.fn());

vi.mock("@calcom/lib/checkIpRateLimitAndThrowError", () => ({ checkIpRateLimitAndThrowError: ipLimit }));
vi.mock("@calcom/lib/checkRateLimitAndThrowError", () => ({ checkRateLimitAndThrowError: emailLimit }));
vi.mock("@calcom/lib/server/PiiHasher", () => ({ hashEmail: (email: string) => `hashed_${email}` }));
vi.mock("@calcom/lib/totp", () => ({ totpRawCheck: vi.fn().mockReturnValue(true) }));

describe("verifyCodeUnAuthenticated rate limits", () => {
  beforeEach(() => {
    ipLimit.mockReset().mockResolvedValue(null);
    emailLimit.mockReset().mockResolvedValue(undefined);
  });

  it("checks the per-IP limit before the per-email key", async () => {
    const order: string[] = [];
    ipLimit.mockImplementation(async () => void order.push("ip"));
    emailLimit.mockImplementation(async () => void order.push("email"));
    const request = { headers: { "x-real-ip": "203.0.113.5" } };

    await verifyCodeUnAuthenticated("a@example.com", "123456", request);

    expect(order).toEqual(["ip", "email"]);
    expect(ipLimit).toHaveBeenCalledWith({
      request,
      identifierPrefix: "emailVerifyCodeIp",
      rateLimitingType: "common",
    });
  });

  it("does not spend the per-email key when the IP is limited", async () => {
    ipLimit.mockRejectedValue(new Error("limited"));

    await expect(
      verifyCodeUnAuthenticated("a@example.com", "123456", { headers: { "x-real-ip": "203.0.113.5" } })
    ).rejects.toThrow("limited");
    expect(emailLimit).not.toHaveBeenCalled();
  });

  it("keeps the per-email limit for callers without a request", async () => {
    await verifyCodeUnAuthenticated("a@example.com", "123456");

    expect(ipLimit).not.toHaveBeenCalled();
    expect(emailLimit).toHaveBeenCalledWith({
      rateLimitingType: "core",
      identifier: "emailVerifyCode:hashed_a@example.com",
    });
  });

  it("shares one per-email key between spellings that differ only in case", async () => {
    await verifyCodeUnAuthenticated("Victim@Example.com", "123456");
    await verifyCodeUnAuthenticated("vIctim@example.com", "123456");

    const identifiers = emailLimit.mock.calls.map(([args]) => args.identifier);
    expect(new Set(identifiers)).toEqual(new Set(["emailVerifyCode:hashed_victim@example.com"]));
  });
});
