import { verifyCodeUnAuthenticated } from "@calcom/features/auth/lib/verifyCodeUnAuthenticated";

export type VerifyBookerCode = (email: string, code: string) => Promise<boolean>;

/**
 * Verifier for one booking request. Every occurrence of a series carries the same code, and checking it
 * each time would use up the per-email rate limit and fail the series halfway through.
 *
 * It remembers only exact email and code pairs that really passed. Occurrences come from the client and
 * can name different event types, so an earlier booking having succeeded proves nothing about the code.
 */
export function createBookerCodeVerifier(): VerifyBookerCode {
  const verifiedPairs = new Set<string>();

  return async (email, code) => {
    const pair = JSON.stringify([email, code]);
    if (verifiedPairs.has(pair)) return true;

    const isValid = await verifyCodeUnAuthenticated(email, code);
    if (isValid) verifiedPairs.add(pair);
    return isValid;
  };
}
