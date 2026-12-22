import { piiHasher } from "./server/PiiHasher";

export type InProcessLimitResult = {
  success: boolean;
  limit: number;
  remaining: number;
  /** Epoch milliseconds, the same unit Unkey reports. */
  reset: number;
};

type Entry = { count: number; resetAt: number };

// Bounds memory: flooding with unique identifiers can never grow the store past this.
export const MAX_IN_PROCESS_RATE_LIMIT_KEYS = 10_000;
const SWEEP_INTERVAL_MS = 1_000;

type Store = { entries: Map<string, Entry>; lastSweepAt: number };

// Next bundles pages/api and app routes separately and rateLimiter() runs on every call, so a
// module-level Map would be one store per bundle and each would allow the full limit.
const STORE_KEY = Symbol.for("cal.diy.inProcessRateLimitStore");
type GlobalWithStore = typeof globalThis & { [STORE_KEY]?: Store };

function getStore(): Store {
  const holder = globalThis as GlobalWithStore;
  holder[STORE_KEY] ??= { entries: new Map(), lastSweepAt: 0 };
  return holder[STORE_KEY];
}

function sweepExpired(store: Store, now: number) {
  store.lastSweepAt = now;
  store.entries.forEach((entry, key) => {
    if (entry.resetAt <= now) store.entries.delete(key);
  });
}

function makeRoom(store: Store, now: number) {
  if (store.entries.size < MAX_IN_PROCESS_RATE_LIMIT_KEYS) return;
  // A full sweep is O(n); doing it at most once per interval keeps a flood of unique keys from
  // turning every request into a full scan.
  if (now - store.lastSweepAt >= SWEEP_INTERVAL_MS) sweepExpired(store, now);
  if (store.entries.size < MAX_IN_PROCESS_RATE_LIMIT_KEYS) return;
  const oldestKey = store.entries.keys().next().value;
  if (oldestKey !== undefined) store.entries.delete(oldestKey);
}

export function inProcessRateLimit({
  type,
  identifier,
  limit,
  windowMs,
  now = Date.now(),
}: {
  type: string;
  identifier: string;
  limit: number;
  windowMs: number;
  now?: number;
}): InProcessLimitResult {
  const store = getStore();
  // Hashed so that neither raw emails nor raw IPs sit in process memory or heap dumps.
  const key = `${type}:${piiHasher.hash(identifier)}`;
  const existing = store.entries.get(key);

  if (!existing || existing.resetAt <= now) {
    store.entries.delete(key);
    makeRoom(store, now);
    const resetAt = now + windowMs;
    store.entries.set(key, { count: 1, resetAt });
    return { success: true, limit, remaining: limit - 1, reset: resetAt };
  }

  if (existing.count >= limit) {
    return { success: false, limit, remaining: 0, reset: existing.resetAt };
  }
  existing.count += 1;
  return { success: true, limit, remaining: limit - existing.count, reset: existing.resetAt };
}

export function getInProcessRateLimitSize() {
  return getStore().entries.size;
}

export function clearInProcessRateLimitStore() {
  getStore().entries.clear();
  getStore().lastSweepAt = 0;
}
