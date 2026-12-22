import type { NextApiRequest, NextApiResponse } from "next";
import type { IntegrationOAuthCallbackState } from "../../types";
import { decodeOAuthState } from "./decodeOAuthState";

/**
 * Strict state check for an OAuth callback. Call it after the session check and before the code exchange.
 * On failure it has already sent the redirect, so the caller only has to return.
 */
export function requireOAuthState(
  req: NextApiRequest,
  res: NextApiResponse,
  appSlug: string
): IntegrationOAuthCallbackState | null {
  const state = decodeOAuthState(req, appSlug);
  if (state) return state;

  // A return URL from a state that failed verification cannot be trusted
  res.redirect(`/apps/${appSlug}?error=oauth_state_invalid`);
  return null;
}
