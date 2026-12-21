"use client";

import { Dialog } from "@calcom/features/components/controlled-dialog";
import { getMemberActions } from "@calcom/features/teams/lib/teamRoles";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import type { MembershipRole } from "@calcom/prisma/enums";
import { Badge } from "@calcom/ui/components/badge";
import { Button } from "@calcom/ui/components/button";
import { ConfirmationDialogContent } from "@calcom/ui/components/dialog";
import { Select } from "@calcom/ui/components/form";
import { useState } from "react";
import { type RoleOption, useRoleOptions } from "../lib/useRoleOptions";
import { TeamRoleBadge } from "./TeamRoleBadge";

export type TeamMember = {
  id: number;
  name: string | null;
  email: string;
  role: MembershipRole;
  accepted: boolean;
};

export function MemberRow({
  member,
  actorRole,
  isSelf,
  isPending,
  roleError,
  onChangeRole,
  onRemove,
  onLeave,
}: {
  member: TeamMember;
  actorRole: MembershipRole;
  isSelf: boolean;
  isPending: boolean;
  roleError?: string;
  onChangeRole: (role: MembershipRole) => void;
  onRemove: () => Promise<unknown> | void;
  onLeave: () => Promise<unknown> | void;
}) {
  const { t } = useLocale();
  const [confirming, setConfirming] = useState<"remove" | "leave" | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const isLeaving = confirming === "leave";
  const displayName = member.name || member.email;
  const closeConfirm = () => {
    setConfirming(null);
    setConfirmError(null);
  };
  const confirm = async () => {
    setConfirmError(null);
    setIsConfirming(true);
    try {
      await (isLeaving ? onLeave() : onRemove());
      closeConfirm();
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : t("something_went_wrong"));
    } finally {
      setIsConfirming(false);
    }
  };
  const actions = getMemberActions({ actorRole, targetRole: member.role, isSelf });
  const roleOptions = useRoleOptions(actions.assignableRoles);

  return (
    <li
      className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"
      data-testid={`member-row-${member.id}`}>
      <div className="min-w-0">
        <p className="truncate font-medium text-emphasis">
          {member.name || member.email}
          {isSelf && <span className="ms-1 text-sm text-subtle">({t("you")})</span>}
        </p>
        <p className="truncate text-sm text-subtle">{member.email}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!member.accepted && <Badge variant="orange">{t("pending")}</Badge>}
        {actions.canChangeRole ? (
          <div className="w-36" data-testid="member-role-select">
            <Select<RoleOption>
              isDisabled={isPending}
              aria-label={t("change_role_for", { name: displayName, interpolation: { escapeValue: false } })}
              options={roleOptions}
              value={roleOptions.find((option) => option.value === member.role)}
              onChange={(option) => option && option.value !== member.role && onChangeRole(option.value)}
            />
          </div>
        ) : (
          <TeamRoleBadge role={member.role} />
        )}
        {actions.canRemove && (
          <Button
            color="destructive"
            variant="icon"
            StartIcon="trash"
            aria-label={t("remove_member")}
            onClick={() => setConfirming("remove")}
          />
        )}
        {actions.canLeave && (
          <Button color="secondary" onClick={() => setConfirming("leave")}>
            {t("leave_team")}
          </Button>
        )}
      </div>
      {roleError && (
        <p className="w-full text-error text-sm" role="alert">
          {roleError}
        </p>
      )}
      <Dialog open={confirming !== null} onOpenChange={(open) => !open && !isConfirming && closeConfirm()}>
        <ConfirmationDialogContent
          variety="danger"
          title={t(isLeaving ? "leave_team" : "remove_member")}
          confirmBtnText={t(isLeaving ? "leave_team" : "remove_member")}
          isPending={isPending || isConfirming}
          onConfirm={(event) => {
            event.preventDefault();
            void confirm();
          }}>
          {t(isLeaving ? "leave_team_confirmation" : "remove_member_confirmation", {
            name: displayName,
            interpolation: { escapeValue: false },
          })}
          {confirmError && (
            <p className="mt-2 text-error text-sm" role="alert">
              {confirmError}
            </p>
          )}
        </ConfirmationDialogContent>
      </Dialog>
    </li>
  );
}
