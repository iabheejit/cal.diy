import logger from "./logger";

const log = logger.getSubLogger({ prefix: ["RateLimit"] });

const LOG_INTERVAL_MS = 60_000;
const MAX_TRACKED_LIMITS = 100;
const rejections = new Map<string, { loggedAt: number; unlogged: number }>();

// Identifiers are `<name>:<subject>`. The subject (hash or user id) must stay out of the log line, and
// out of the throttle key, or a flood from many clients would write one line per client.
function limitNameFor(identifier: string): string {
  const names = identifier
    .split(":")
    .slice(0, -1)
    .filter((segment) => !/^(\d+|[0-9a-f]{32})$/.test(segment));
  return names.join(":") || "unnamed";
}

/**
 * Rejections answer 429, which the tRPC and app-route error handlers do not log. Without this line an
 * operator cannot tell a limit that blocks real visitors from a quiet day.
 */
export function logRateLimitRejection(identifier: string, rateLimitingType: string): void {
  const limitName = limitNameFor(identifier);
  const now = Date.now();
  const previous = rejections.get(limitName);
  if (previous && now - previous.loggedAt < LOG_INTERVAL_MS) {
    previous.unlogged += 1;
    return;
  }
  if (!previous && rejections.size >= MAX_TRACKED_LIMITS) rejections.clear();
  rejections.set(limitName, { loggedAt: now, unlogged: 0 });
  log.warn("Rate limit exceeded", {
    limitName,
    rateLimitingType,
    rejectedSinceLastLog: (previous?.unlogged ?? 0) + 1,
  });
}

export function resetRateLimitRejectionLogForTests(): void {
  rejections.clear();
}
