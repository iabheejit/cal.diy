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

function expandIpv6(address: string): number[] | null {
  let text = address;
  const lastColon = text.lastIndexOf(":");
  const tail = text.slice(lastColon + 1);
  if (tail.includes(".")) {
    const octets = tail.split(".").map(Number);
    text = `${text.slice(0, lastColon + 1)}${((octets[0] << 8) | octets[1]).toString(16)}:${(
      (octets[2] << 8) | octets[3]
    ).toString(16)}`;
  }
  const [head, rest, extra] = text.split("::");
  if (extra !== undefined) return null;
  const headGroups = head ? head.split(":") : [];
  const restGroups = rest === undefined ? [] : rest ? rest.split(":") : [];
  const missing = 8 - headGroups.length - restGroups.length;
  if (rest === undefined ? missing !== 0 : missing < 1) return null;
  const groups = [...headGroups, ...Array<string>(rest === undefined ? 0 : missing).fill("0"), ...restGroups];
  return groups.map((group) => Number.parseInt(group, 16));
}

/**
 * One client with an ordinary /64 can choose a fresh IPv6 address per request, so the key must be the
 * /64 prefix. IPv4-mapped addresses are the IPv4 address in disguise and share its bucket.
 */
function toRateLimitKey(address: string): string {
  if (isIP(address) !== 6) return address.toLowerCase();
  const groups = expandIpv6(address);
  if (!groups) return address.toLowerCase();
  const isIpv4Mapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  if (isIpv4Mapped) {
    return `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
  }
  return `${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(":")}::/64`;
}

/**
 * Client IP to use as a rate-limit key. Reads only `x-real-ip`, the header Railway sets, and nothing
 * else: `cf-connecting-ip`, `true-client-ip` and `x-forwarded-for` can be forged by the caller when
 * nothing in front of the app strips them, which would let anyone pick a fresh bucket per request.
 *
 * IPv6 addresses are reduced to their /64 prefix (see toRateLimitKey).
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
  return toRateLimitKey(candidate);
}

export function resetRateLimitClientIpWarningForTests() {
  lastWarnAt = 0;
}
