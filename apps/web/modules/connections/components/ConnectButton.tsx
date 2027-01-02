import useAddAppMutation from "@calcom/app-store/_utils/useAddAppMutation";
import { WEBAPP_URL } from "@calcom/lib/constants";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import type { App } from "@calcom/types/App";
import { Button } from "@calcom/ui/components/button";
import { showToast } from "@calcom/ui/components/toast";

export function ConnectButton({ type, name, label }: { type: App["type"]; name: string; label: string }) {
  const { t } = useLocale();
  const connect = useAddAppMutation(null, {
    returnTo: `${WEBAPP_URL}/connections`,
    onError: () => showToast(t("oauth_connection_failed"), "error"),
  });

  return (
    <Button
      color="secondary"
      aria-label={`${label}: ${name}`}
      // The browser is on its way to the provider once this has succeeded
      loading={connect.isPending || connect.isSuccess}
      onClick={() => connect.mutate({ type })}>
      {label}
    </Button>
  );
}
