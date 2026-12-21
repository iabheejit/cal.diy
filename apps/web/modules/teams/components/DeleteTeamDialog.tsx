"use client";

import { Dialog } from "@calcom/features/components/controlled-dialog";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { Button } from "@calcom/ui/components/button";
import { DialogClose, DialogContent, DialogFooter } from "@calcom/ui/components/dialog";
import { TextField } from "@calcom/ui/components/form";
import { useState } from "react";

export function DeleteTeamDialog({
  teamName,
  isPending,
  error,
  onConfirm,
}: {
  teamName: string;
  isPending: boolean;
  error?: string;
  onConfirm: () => void;
}) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [typedName, setTypedName] = useState("");
  // Exact match on purpose: this is the last guard before every member loses the team.
  const confirmed = typedName === teamName;

  return (
    <>
      <Button color="destructive" StartIcon="trash" onClick={() => setOpen(true)} data-testid="delete-team">
        {t("delete_team")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setTypedName("");
        }}>
        <DialogContent type="creation" title={t("delete_team")} description={t("delete_team_confirmation")}>
          <TextField
            label={t("type_team_name_to_confirm", { teamName, interpolation: { escapeValue: false } })}
            name="confirmTeamName"
            autoComplete="off"
            value={typedName}
            onChange={(event) => setTypedName(event.target.value)}
          />
          {error && (
            <p className="mt-2 text-error text-sm" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose />
            <Button
              color="destructive"
              disabled={!confirmed}
              loading={isPending}
              onClick={onConfirm}
              data-testid="confirm-delete-team">
              {t("delete_team")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
