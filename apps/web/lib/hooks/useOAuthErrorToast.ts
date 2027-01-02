import { useLocale } from "@calcom/lib/hooks/useLocale";
import { showToast } from "@calcom/ui/components/toast";
import useRouterQuery from "@lib/hooks/useRouterQuery";
import { useEffect } from "react";

// The query string is user controlled, so only known keys are translated
export const TOASTABLE_OAUTH_ERRORS: ReadonlySet<string> = new Set([
  "account_already_linked",
  "no_default_calendar",
  "something_went_wrong",
  "oauth_state_invalid",
  "oauth_access_denied",
  "oauth_missing_permissions",
  "oauth_connection_failed",
  "zoho_unsupported_data_centre",
]);

/** Shows the error an app's OAuth callback put in the URL of the page it sent the user back to */
export function useOAuthErrorToast() {
  const { t } = useLocale();
  const { error, setQuery: setError } = useRouterQuery("error");

  useEffect(() => {
    if (!error || !TOASTABLE_OAUTH_ERRORS.has(error)) return;
    // The id keeps two components on one page from showing it twice
    showToast(t(error), "error", { id: error });
    setError(undefined);
  }, [error, setError, t]);
}
