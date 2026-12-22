import { checkIpRateLimitAndThrowError } from "@calcom/lib/checkIpRateLimitAndThrowError";

type SlotsProcedure = "getSchedule" | "reserveSlot";

// Public and unauthenticated, so the visitor's IP is the only thing to key on. Each procedure gets
// its own bucket (200 per 60s, the `common` type) so reserving slots cannot starve loading them.
export async function checkSlotsRateLimit(
  request: Parameters<typeof checkIpRateLimitAndThrowError>[0]["request"],
  procedure: SlotsProcedure
) {
  await checkIpRateLimitAndThrowError({
    request,
    identifierPrefix: `slots:${procedure}`,
    rateLimitingType: "common",
  });
}
