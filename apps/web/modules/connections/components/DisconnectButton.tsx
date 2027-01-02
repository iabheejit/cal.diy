import { useLocale } from "@calcom/lib/hooks/useLocale";
import { trpc } from "@calcom/trpc/react";
import { Button } from "@calcom/ui/components/button";
import { ConfirmationDialogContent, Dialog, DialogTrigger } from "@calcom/ui/components/dialog";
import { showToast } from "@calcom/ui/components/toast";
import { useState } from "react";

export function DisconnectButton({
  credentialId,
  name,
  consequence,
}: {
  credentialId: number;
  name: string;
  consequence: string;
}) {
  const { t } = useLocale();
  const [isOpen, setIsOpen] = useState(false);
  const utils = trpc.useUtils();
  const disconnect = trpc.viewer.credentials.delete.useMutation({
    onSuccess: () => showToast(t("connection_removed", { name }), "success"),
    onError: () => showToast(t("error_removing_app"), "error"),
    onSettled: async () => {
      setIsOpen(false);
      await Promise.all([
        utils.viewer.calendars.connectedCalendars.invalidate(),
        utils.viewer.apps.integrations.invalidate(),
        utils.viewer.apps.getUsersDefaultConferencingApp.invalidate(),
      ]);
    },
  });

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button color="minimal" aria-label={`${t("disconnect")}: ${name}`} loading={disconnect.isPending}>
          {t("disconnect")}
        </Button>
      </DialogTrigger>
      <ConfirmationDialogContent
        variety="danger"
        title={t("disconnect_name", { name })}
        confirmBtnText={t("disconnect")}
        isPending={disconnect.isPending}
        onConfirm={(event) => {
          event.preventDefault();
          disconnect.mutate({ id: credentialId });
        }}>
        <p className="mt-2 text-default text-sm">{consequence}</p>
      </ConfirmationDialogContent>
    </Dialog>
  );
}
