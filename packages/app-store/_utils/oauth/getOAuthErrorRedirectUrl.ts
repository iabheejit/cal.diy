import { getSafeRedirectUrl } from "@calcom/lib/getSafeRedirectUrl";
import type { IntegrationOAuthCallbackState } from "../../types";

/** Only pass a state that has already been verified, since its return URLs are followed */
export function getOAuthErrorRedirectUrl(
  state: IntegrationOAuthCallbackState,
  appSlug: string,
  errorCode: string
) {
  const url =
    getSafeRedirectUrl(state.onErrorReturnTo) ?? getSafeRedirectUrl(state.returnTo) ?? `/apps/${appSlug}`;
  return `${url}${url.includes("?") ? "&" : "?"}error=${errorCode}`;
}
