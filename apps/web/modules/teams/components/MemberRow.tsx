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
import { TeamRoleBadge } from "./TeamRoleBadge";

export type TeamMember = {
  id: number;
  name: string | null;
  email: string;
  role: MembershipRole;
  accepted: boolean;
};

type RoleOption = { label: string; value: MembershipRole };

export function MemberRow({
  member,
  actorRole,
  isSelf,
  isPending,
  onChangeRole,
  onRemove,
  onLeave,
}: {
  member: TeamMember;
  actorRole: MembershipRole;
  isSelf: boolean;
  isPending: boolean;
  onChangeRole: (role: MembershipRole) => void;
  onRemove: () => void;
  onLeave: () => void;
}) {
  const { t } = useLocale();
  const [confirming, setConfirming] = useState<"remove" | "leave" | null>(null);
  const actions = getMemberActions({ actorRole, targetRole: member.role, isSelf });
  const roleOptions: RoleOption[] = actions.assignableRoles.map((role) => ({
    label: t(role.toLowerCase()),
    value: role,
  }));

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
      <Dialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <ConfirmationDialogContent
          variety="danger"
          title={t(confirming === "leave" ? "leave_team" : "remove_member")}
          confirmBtnText={t(confirming === "leave" ? "leave_team" : "remove_member")}
          isPending={isPending}
          onConfirm={(event) => {
            event.preventDefault();
            if (confirming === "leave") onLeave();
            else onRemove();
            setConfirming(null);
          }}>
          {t(confirming === "leave" ? "leave_team_confirmation" : "remove_member_confirmation", {
            name: member.name || member.email,
          })}
        </ConfirmationDialogContent>
      </Dialog>
    </li>
  );
}
