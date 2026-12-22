import { piiHasher } from "./server/PiiHasher";

export type InProcessLimitResult = {
  success: boolean;
  limit: number;
  remaining: number;
  /** Epoch milliseconds, the same unit Unkey reports. */
  reset: number;
};

type Entry = { count: number; resetAt: number };

// Bounds memory: flooding with unique identifiers can never grow the store past
// MAX_IN_PROCESS_RATE_LIMIT_PREFIXES * MAX_IN_PROCESS_RATE_LIMIT_KEYS_PER_PREFIX keys in total
// (at most 33 * 5,000 = 165,000 small entries, roughly tens of MB).
export const MAX_IN_PROCESS_RATE_LIMIT_KEYS_PER_PREFIX = 5_000;
// Real prefixes number a few dozen; one extra bucket catches everything else.
export const MAX_IN_PROCESS_RATE_LIMIT_PREFIXES = 32;
const SHARED_BUCKET = "shared";
const SWEEP_INTERVAL_MS = 1_000;

type Bucket = { entries: Map<string, Entry>; lastSweepAt: number };
type Store = { buckets: Map<string, Bucket> };

// Next bundles pages/api and app routes separately and rateLimiter() runs on every call, so a
// module-level Map would be one store per bundle and each would allow the full limit.
const STORE_KEY = Symbol.for("cal.diy.inProcessRateLimitStore");
type GlobalWithStore = typeof globalThis & { [STORE_KEY]?: Store };

function getStore(): Store {
  const holder = globalThis as GlobalWithStore;
  holder[STORE_KEY] ??= { buckets: new Map() };
  return holder[STORE_KEY];
}

// Identifiers are written as `<prefix>:<subject>` or `<prefix>.<subject>` by code. Anything else,
// such as a bare value or an email, falls into the shared bucket so a caller-chosen string can
// never create its own bucket.
const PREFIX_PATTERN = /^([A-Za-z][A-Za-z0-9_-]*)[:.]/;

function bucketNameFor(identifier: string) {
  return PREFIX_PATTERN.exec(identifier)?.[1] ?? SHARED_BUCKET;
}

// Capacity is isolated per prefix so a flood of one kind of key (for example one key per
// caller-supplied email) cannot evict the limits, including blocked ones, of every other kind.
function getBucket(store: Store, name: string): Bucket {
  const existing = store.buckets.get(name);
  if (existing) return existing;
  const resolved =
    store.buckets.size >= MAX_IN_PROCESS_RATE_LIMIT_PREFIXES && name !== SHARED_BUCKET ? SHARED_BUCKET : name;
  const known = store.buckets.get(resolved);
  if (known) return known;
  const created: Bucket = { entries: new Map(), lastSweepAt: 0 };
  store.buckets.set(resolved, created);
  return created;
}

function sweepExpired(bucket: Bucket, now: number) {
  bucket.lastSweepAt = now;
  bucket.entries.forEach((entry, key) => {
    if (entry.resetAt <= now) bucket.entries.delete(key);
  });
}

function makeRoom(bucket: Bucket, now: number) {
  if (bucket.entries.size < MAX_IN_PROCESS_RATE_LIMIT_KEYS_PER_PREFIX) return;
  // A full sweep is O(n); doing it at most once per interval keeps a flood of unique keys from
  // turning every request into a full scan.
  if (now - bucket.lastSweepAt >= SWEEP_INTERVAL_MS) sweepExpired(bucket, now);
  if (bucket.entries.size < MAX_IN_PROCESS_RATE_LIMIT_KEYS_PER_PREFIX) return;
  const oldestKey = bucket.entries.keys().next().value;
  if (oldestKey !== undefined) bucket.entries.delete(oldestKey);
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
  const bucket = getBucket(store, bucketNameFor(identifier));
  // Hashed so that neither raw emails nor raw IPs sit in process memory or heap dumps.
  const key = `${type}:${piiHasher.hash(identifier)}`;
  const existing = bucket.entries.get(key);

  if (!existing || existing.resetAt <= now) {
    bucket.entries.delete(key);
    makeRoom(bucket, now);
    const resetAt = now + windowMs;
    bucket.entries.set(key, { count: 1, resetAt });
    return { success: true, limit, remaining: limit - 1, reset: resetAt };
  }

  if (existing.count >= limit) {
    return { success: false, limit, remaining: 0, reset: existing.resetAt };
  }
  existing.count += 1;
  return { success: true, limit, remaining: limit - existing.count, reset: existing.resetAt };
}

export function getInProcessRateLimitSize() {
  let total = 0;
  getStore().buckets.forEach((bucket) => {
    total += bucket.entries.size;
  });
  return total;
}

export function clearInProcessRateLimitStore() {
  getStore().buckets.clear();
}
