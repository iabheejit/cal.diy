import { isIP } from "node:net";
import logger from "./logger";

const log = logger.getSubLogger({ prefix: ["RateLimitClientIp"] });

type HeaderValue = string | string[] | undefined | null;
type RequestWithHeaders = { headers?: Headers | Record<string, HeaderValue> | null };

const WARN_INTERVAL_MS = 60_000;
let lastWarnAt = 0;

function warnUnusableHeader(reason: string) {
  const now = Date.now();
  if (now - lastWarnAt < WARN_INTERVAL_MS) return;
  lastWarnAt = now;
  log.warn(`Rate limiting by IP skipped: ${reason}`);
}

function readHeader(request: RequestWithHeaders, name: string): HeaderValue {
  const { headers } = request;
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === "function") return (headers as Headers).get(name);
  return (headers as Record<string, HeaderValue>)[name];
}

/**
 * Client IP to use as a rate-limit key. Reads only `x-real-ip`, the header Railway sets, and nothing
 * else: `cf-connecting-ip`, `true-client-ip` and `x-forwarded-for` can be forged by the caller when
 * nothing in front of the app strips them, which would let anyone pick a fresh bucket per request.
 *
 * Returns null when the header is missing, repeated, a list, or not an IP address. Callers must skip
 * the per-IP limit then instead of using a shared fallback value: a shared bucket would let one
 * misconfigured proxy lock every visitor out at once.
 */
export function getRateLimitClientIp(request: RequestWithHeaders): string | null {
  const value = readHeader(request, "x-real-ip");
  if (value === undefined || value === null || value === "") {
    warnUnusableHeader("x-real-ip header is missing");
    return null;
  }
  if (typeof value !== "string") {
    warnUnusableHeader("x-real-ip header was sent more than once");
    return null;
  }
  const candidate = value.trim();
  if (!isIP(candidate)) {
    warnUnusableHeader("x-real-ip header is not a single IP address");
    return null;
  }
  return candidate.toLowerCase();
}

export function resetRateLimitClientIpWarningForTests() {
  lastWarnAt = 0;
}
