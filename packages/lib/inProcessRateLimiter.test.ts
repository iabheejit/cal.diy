import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearInProcessRateLimitStore,
  getInProcessRateLimitSize,
  inProcessRateLimit,
  MAX_IN_PROCESS_RATE_LIMIT_KEYS_PER_PREFIX,
  MAX_IN_PROCESS_RATE_LIMIT_PREFIXES,
} from "./inProcessRateLimiter";

const base = { type: "core", limit: 3, windowMs: 60_000 };

describe("inProcessRateLimit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    clearInProcessRateLimitStore();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows N calls and rejects call N+1", () => {
    const results = Array.from({ length: 4 }, () => inProcessRateLimit({ ...base, identifier: "a" }));
    expect(results.map((r) => r.success)).toEqual([true, true, true, false]);
    expect(results.map((r) => r.remaining)).toEqual([2, 1, 0, 0]);
  });

  it("reports reset as epoch milliseconds at the end of the window", () => {
    const { reset } = inProcessRateLimit({ ...base, identifier: "a" });
    expect(reset).toBe(Date.now() + 60_000);
    vi.advanceTimersByTime(10_000);
    expect(inProcessRateLimit({ ...base, identifier: "a" }).reset).toBe(reset);
  });

  it("keeps rejecting until the window ends, then starts a new one", () => {
    for (let i = 0; i < 3; i++) inProcessRateLimit({ ...base, identifier: "a" });
    vi.advanceTimersByTime(59_999);
    expect(inProcessRateLimit({ ...base, identifier: "a" }).success).toBe(false);
    vi.advanceTimersByTime(1);
    const fresh = inProcessRateLimit({ ...base, identifier: "a" });
    expect(fresh.success).toBe(true);
    expect(fresh.remaining).toBe(2);
  });

  it("keeps two identifiers apart", () => {
    for (let i = 0; i < 3; i++) inProcessRateLimit({ ...base, identifier: "a" });
    expect(inProcessRateLimit({ ...base, identifier: "a" }).success).toBe(false);
    expect(inProcessRateLimit({ ...base, identifier: "b" }).success).toBe(true);
  });

  it("keeps two limit types apart for the same identifier", () => {
    for (let i = 0; i < 3; i++) inProcessRateLimit({ ...base, identifier: "a" });
    expect(inProcessRateLimit({ ...base, identifier: "a" }).success).toBe(false);
    expect(inProcessRateLimit({ ...base, type: "common", identifier: "a" }).success).toBe(true);
  });

  it("evicts expired keys when the store is full", () => {
    for (let i = 0; i < MAX_IN_PROCESS_RATE_LIMIT_KEYS_PER_PREFIX; i++) {
      inProcessRateLimit({ ...base, identifier: `p:old-${i}` });
    }
    expect(getInProcessRateLimitSize()).toBe(MAX_IN_PROCESS_RATE_LIMIT_KEYS_PER_PREFIX);
    vi.advanceTimersByTime(60_001);
    inProcessRateLimit({ ...base, identifier: "p:new" });
    expect(getInProcessRateLimitSize()).toBe(1);
  });

  it("never exceeds the maximum when flooded with unique keys", () => {
    for (let i = 0; i < MAX_IN_PROCESS_RATE_LIMIT_KEYS_PER_PREFIX * 2; i++) {
      inProcessRateLimit({ ...base, identifier: `p:flood-${i}` });
    }
    expect(getInProcessRateLimitSize()).toBe(MAX_IN_PROCESS_RATE_LIMIT_KEYS_PER_PREFIX);
  });

  it("does not hold raw identifiers in the store", () => {
    inProcessRateLimit({ ...base, identifier: "person@example.com" });
    const holder = globalThis as unknown as Record<
      symbol,
      { buckets: Map<string, { entries: Map<string, unknown> }> }
    >;
    const store = holder[Symbol.for("cal.diy.inProcessRateLimitStore")];
    const keys = [...store.buckets.values()].flatMap((bucket) => [...bucket.entries.keys()]);
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toContain("person@example.com");
  });

  it("shares one store through globalThis", () => {
    const holder = globalThis as unknown as Record<symbol, unknown>;
    inProcessRateLimit({ ...base, identifier: "a" });
    expect(holder[Symbol.for("cal.diy.inProcessRateLimitStore")]).toBeDefined();
  });

  it("keeps a blocked key under one prefix blocked while another prefix is flooded", () => {
    for (let i = 0; i < 3; i++) inProcessRateLimit({ ...base, identifier: "login:victim" });
    expect(inProcessRateLimit({ ...base, identifier: "login:victim" }).success).toBe(false);

    for (let i = 0; i < MAX_IN_PROCESS_RATE_LIMIT_KEYS_PER_PREFIX * 3; i++) {
      inProcessRateLimit({ ...base, identifier: `emailVerifyCode:flood-${i}` });
    }

    expect(inProcessRateLimit({ ...base, identifier: "login:victim" }).success).toBe(false);
  });

  it("bounds total memory when callers invent many prefixes", () => {
    for (let p = 0; p < MAX_IN_PROCESS_RATE_LIMIT_PREFIXES * 3; p++) {
      for (let i = 0; i < 10; i++) inProcessRateLimit({ ...base, identifier: `prefix${p}:k${i}` });
    }
    expect(getInProcessRateLimitSize()).toBeLessThanOrEqual(
      (MAX_IN_PROCESS_RATE_LIMIT_PREFIXES + 1) * MAX_IN_PROCESS_RATE_LIMIT_KEYS_PER_PREFIX
    );
    const holder = globalThis as unknown as Record<symbol, { buckets: Map<string, unknown> }>;
    expect(holder[Symbol.for("cal.diy.inProcessRateLimitStore")].buckets.size).toBeLessThanOrEqual(
      MAX_IN_PROCESS_RATE_LIMIT_PREFIXES + 1
    );
  });

  it("puts identifiers without a code prefix, such as emails, in the shared bucket", () => {
    inProcessRateLimit({ ...base, identifier: "jane.doe@example.com" });
    inProcessRateLimit({ ...base, identifier: "203.0.113.5" });
    const holder = globalThis as unknown as Record<symbol, { buckets: Map<string, unknown> }>;
    expect([...holder[Symbol.for("cal.diy.inProcessRateLimitStore")].buckets.keys()]).toEqual(["shared"]);
  });
});
