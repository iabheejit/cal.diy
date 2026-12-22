import { checkRateLimitAndThrowError } from "./checkRateLimitAndThrowError";
import { getRateLimitClientIp } from "./getRateLimitClientIp";
import type { RateLimitHelper } from "./rateLimit";
import { piiHasher } from "./server/PiiHasher";

type Props = {
  request: Parameters<typeof getRateLimitClientIp>[0];
  identifierPrefix: string;
  rateLimitingType?: RateLimitHelper["rateLimitingType"];
  /** Already hashed value to key on when the request has no usable client IP. Without it the check is skipped. */
  fallbackIdentifier?: string;
};

export async function checkIpRateLimitAndThrowError({
  request,
  identifierPrefix,
  rateLimitingType = "core",
  fallbackIdentifier,
}: Props) {
  const ip = getRateLimitClientIp(request);
  const subject = ip ? piiHasher.hash(ip) : fallbackIdentifier;
  if (!subject) return null;
  return checkRateLimitAndThrowError({ rateLimitingType, identifier: `${identifierPrefix}:${subject}` });
}
