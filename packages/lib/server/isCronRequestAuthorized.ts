import { createHash, timingSafeEqual } from "node:crypto";
import process from "node:process";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function getAcceptedCredentials(): string[] {
  const apiKey = process.env.CRON_API_KEY;
  const secret = process.env.CRON_SECRET;
  const accepted: string[] = [];
  if (apiKey?.trim()) accepted.push(apiKey);
  // An unset secret must never turn into the accepted value "Bearer undefined".
  if (secret?.trim()) accepted.push(`Bearer ${secret}`);
  return accepted;
}

export function isCronRequestAuthorized(
  request: Pick<Request, "headers" | "url">,
  options: { allowQueryKey?: boolean } = {}
): boolean {
  let credential = request.headers.get("authorization");
  if (credential === null && options.allowQueryKey) {
    credential = new URL(request.url).searchParams.get("apiKey");
  }
  if (!credential) return false;

  const received = digest(credential);
  let authorized = false;
  for (const accepted of getAcceptedCredentials()) {
    // Digests have equal length, and every candidate is compared so timing does not reveal which matched.
    if (timingSafeEqual(received, digest(accepted))) authorized = true;
  }
  return authorized;
}
