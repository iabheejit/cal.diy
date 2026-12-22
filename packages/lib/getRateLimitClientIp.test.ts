import { beforeEach, describe, expect, it, vi } from "vitest";
import { getRateLimitClientIp, resetRateLimitClientIpWarningForTests } from "./getRateLimitClientIp";

const warn = vi.hoisted(() => vi.fn());
vi.mock("./logger", () => ({
  default: { getSubLogger: () => ({ warn }) },
}));

describe("getRateLimitClientIp", () => {
  beforeEach(() => {
    warn.mockClear();
    resetRateLimitClientIpWarningForTests();
  });

  it("reads x-real-ip from a Web Request", () => {
    const request = new Request("https://example.com", { headers: { "x-real-ip": "203.0.113.5" } });
    expect(getRateLimitClientIp(request)).toBe("203.0.113.5");
  });

  it("reads x-real-ip from a Node style header record", () => {
    expect(getRateLimitClientIp({ headers: { "x-real-ip": " 2001:DB8::1 " } })).toBe("2001:db8:0:0::/64");
  });

  it.each([
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
    ["2001:db8:1:2::9", "2001:db8:1:2::/64"],
    ["2001:DB8:1:2:ffff:ffff:ffff:ffff", "2001:db8:1:2::/64"],
    ["::1", "0:0:0:0::/64"],
    ["::", "0:0:0:0::/64"],
    ["fe80::1:2", "fe80:0:0:0::/64"],
    ["::ffff:9.9.9.9", "9.9.9.9"],
    ["::ffff:0909:0909", "9.9.9.9"],
    ["0:0:0:0:0:ffff:9.9.9.9", "9.9.9.9"],
    ["64:ff9b::9.9.9.9", "64:ff9b:0:0::/64"],
  ])("uses the /64 prefix for IPv6 address %s", (address, key) => {
    expect(getRateLimitClientIp({ headers: { "x-real-ip": address } })).toBe(key);
  });

  it("gives every address in one /64 the same key", () => {
    const keys = new Set(
      Array.from({ length: 50 }, (_unused, i) =>
        getRateLimitClientIp({ headers: { "x-real-ip": `2001:db8:aaaa:bbbb::${i.toString(16)}:${i + 1}` } })
      )
    );
    expect(keys.size).toBe(1);
  });

  it("is not changed by cf-connecting-ip, true-client-ip or x-forwarded-for", () => {
    const withHeaders = (extra: Record<string, string>) =>
      getRateLimitClientIp(
        new Request("https://example.com", { headers: { "x-real-ip": "203.0.113.5", ...extra } })
      );
    const baseline = withHeaders({});
    expect(withHeaders({ "cf-connecting-ip": "1.1.1.1" })).toBe(baseline);
    expect(withHeaders({ "true-client-ip": "2.2.2.2" })).toBe(baseline);
    expect(withHeaders({ "x-forwarded-for": "3.3.3.3, 4.4.4.4" })).toBe(baseline);
  });

  it("does not use the other headers when x-real-ip is missing", () => {
    const request = new Request("https://example.com", {
      headers: { "cf-connecting-ip": "1.1.1.1", "true-client-ip": "2.2.2.2", "x-forwarded-for": "3.3.3.3" },
    });
    expect(getRateLimitClientIp(request)).toBeNull();
  });

  it.each([
    ["missing", {}],
    ["empty", { "x-real-ip": "" }],
    ["not an IP", { "x-real-ip": "not-an-ip" }],
    ["a list", { "x-real-ip": "1.2.3.4, 5.6.7.8" }],
    ["sent twice", { "x-real-ip": ["1.2.3.4", "5.6.7.8"] }],
    ["an IP with a port", { "x-real-ip": "1.2.3.4:443" }],
  ])("returns null instead of a shared value when x-real-ip is %s", (_name, headers) => {
    expect(getRateLimitClientIp({ headers: headers as Record<string, string | string[]> })).toBeNull();
  });

  it("returns null when the request has no headers at all", () => {
    expect(getRateLimitClientIp({})).toBeNull();
    expect(getRateLimitClientIp({ headers: null })).toBeNull();
  });

  it("logs the problem, but at most once per minute", () => {
    vi.useFakeTimers();
    try {
      getRateLimitClientIp({ headers: {} });
      getRateLimitClientIp({ headers: {} });
      expect(warn).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(60_000);
      getRateLimitClientIp({ headers: {} });
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("never logs the header value", () => {
    getRateLimitClientIp({ headers: { "x-real-ip": "secret-looking-value" } });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret-looking-value");
  });
});
