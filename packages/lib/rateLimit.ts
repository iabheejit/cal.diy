import { Ratelimit, type LimitOptions, type RatelimitResponse } from "@unkey/ratelimit";

import { isIpInBanListString } from "./getIP";
import { inProcessRateLimit } from "./inProcessRateLimiter";
import logger from "./logger";

const log = logger.getSubLogger({ prefix: ["RateLimit"] });

export { type RatelimitResponse };

export type RateLimitHelper = {
  rateLimitingType?:
    | "core"
    | "forcedSlowMode"
    | "common"
    | "api"
    | "ai"
    | "sms"
    | "smsMonth"
    | "instantMeeting";
  identifier: string;
  opts?: LimitOptions;
  /**
   * Using a callback instead of a regular return to provide headers even
   * when the rate limit is reached and an error is thrown.
   **/
  onRateLimiterResponse?: (response: RatelimitResponse) => void;
};

export const API_KEY_RATE_LIMIT = 30;

/**
 * Single source of truth for both the Unkey limiters and the in-process fallback.
 */
const RATE_LIMITS = {
  core: { limit: 10, duration: "60s" },
  instantMeeting: { limit: 1, duration: "10m" },
  common: { limit: 200, duration: "60s" },
  forcedSlowMode: { limit: 1, duration: "30s" },
  api: { limit: API_KEY_RATE_LIMIT, duration: "60s" },
  ai: { limit: 20, duration: "1d" },
  sms: { limit: 50, duration: "5m" },
  smsMonth: { limit: 250, duration: "30d" },
} as const;

type RateLimitingType = keyof typeof RATE_LIMITS;

// The sms types lock the user or team in the database when exceeded (see smsLockState.ts), and the
// identifiers used by sms-manager do not name a user or team. Enforcing them without Unkey would
// risk locking accounts on a guess, so they stay open until that is decided.
const UNENFORCED_IN_PROCESS: ReadonlySet<RateLimitingType> = new Set<RateLimitingType>(["sms", "smsMonth"]);

const DURATION_UNIT_MS = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

function durationToMs(duration: string) {
  const match = /^(\d+)(ms|s|m|h|d)$/.exec(duration);
  if (!match) throw new Error(`Unsupported rate limit duration: ${duration}`);
  return Number(match[1]) * DURATION_UNIT_MS[match[2] as keyof typeof DURATION_UNIT_MS];
}

let warned = false;

function inProcessRateLimiterFor() {
  if (!warned) {
    log.warn("UNKEY_ROOT_KEY is not set: rate limits are enforced in memory, per server process.");
    warned = true;
  }

  return async ({ rateLimitingType = "core", identifier }: RateLimitHelper): Promise<RatelimitResponse> => {
    if (UNENFORCED_IN_PROCESS.has(rateLimitingType)) {
      return { success: true, limit: 10, remaining: 999, reset: 0 } as RatelimitResponse;
    }
    const type = isIpInBanListString(identifier) ? "forcedSlowMode" : rateLimitingType;
    const { limit, duration } = RATE_LIMITS[type];
    return inProcessRateLimit({
      type,
      identifier,
      limit,
      windowMs: durationToMs(duration),
    }) as RatelimitResponse;
  };
}

export function rateLimiter() {
  const { UNKEY_ROOT_KEY } = process.env;

  if (!UNKEY_ROOT_KEY) {
    // All end-to-end traffic shares one IP, so any per-IP limit would fail the suite.
    if (process.env.NEXT_PUBLIC_IS_E2E === "1") {
      return async () => ({ success: true, limit: 10, remaining: 999, reset: 0 }) as RatelimitResponse;
    }
    return inProcessRateLimiterFor();
  }

  const timeout = {
    fallback: { success: true, limit: 10, remaining: 999, reset: 0 },
    ms: 5000,
  };

  const onError = (err: Error, identifier: string) => {
    log.error("Unkey rate limiter encountered unknown error", {
      error: err.message,
      stack: err.stack,
      identifier,
      timestamp: new Date().toISOString(),
    });
    return { success: true, limit: 10, remaining: 999, reset: 0 };
  };

  const limiter = {
    core: new Ratelimit({
      rootKey: UNKEY_ROOT_KEY,
      namespace: "core",
      ...RATE_LIMITS.core,
      timeout,
      onError,
    }),
    instantMeeting: new Ratelimit({
      rootKey: UNKEY_ROOT_KEY,
      namespace: "instantMeeting",
      ...RATE_LIMITS.instantMeeting,
      timeout,
      onError,
    }),
    common: new Ratelimit({
      rootKey: UNKEY_ROOT_KEY,
      namespace: "common",
      ...RATE_LIMITS.common,
      timeout,
      onError,
    }),
    forcedSlowMode: new Ratelimit({
      rootKey: UNKEY_ROOT_KEY,
      namespace: "forcedSlowMode",
      ...RATE_LIMITS.forcedSlowMode,
      timeout,
      onError,
    }),
    api: new Ratelimit({
      rootKey: UNKEY_ROOT_KEY,
      namespace: "api",
      ...RATE_LIMITS.api,
      timeout,
      onError,
    }),
    ai: new Ratelimit({
      rootKey: UNKEY_ROOT_KEY,
      namespace: "ai",
      ...RATE_LIMITS.ai,
      timeout,
      onError,
    }),
    sms: new Ratelimit({
      rootKey: UNKEY_ROOT_KEY,
      namespace: "sms",
      ...RATE_LIMITS.sms,
      timeout,
      onError,
    }),
    smsMonth: new Ratelimit({
      rootKey: UNKEY_ROOT_KEY,
      namespace: "smsMonth",
      ...RATE_LIMITS.smsMonth,
      timeout,
      onError,
    }),
  };

  async function rateLimit({ rateLimitingType = "core", identifier, opts }: RateLimitHelper) {
    if (isIpInBanListString(identifier)) {
      return await limiter.forcedSlowMode.limit(identifier, opts);
    }

    return await limiter[rateLimitingType].limit(identifier, opts);
  }

  return rateLimit;
}
