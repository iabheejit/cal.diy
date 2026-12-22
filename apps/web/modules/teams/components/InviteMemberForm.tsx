"use client";

import { getInvitableRoles } from "@calcom/features/teams/lib/teamRoles";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { MembershipRole } from "@calcom/prisma/enums";
import { trpc } from "@calcom/trpc/react";
import { Button } from "@calcom/ui/components/button";
import { Label, Select, TextField } from "@calcom/ui/components/form";
import { showToast } from "@calcom/ui/components/toast";
import type { FormEvent } from "react";
import { useState } from "react";
import { type RoleOption, useRoleOptions } from "../lib/useRoleOptions";

export function InviteMemberForm({ teamId, actorRole }: { teamId: number; actorRole: MembershipRole }) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const roleOptions = useRoleOptions(getInvitableRoles(actorRole));
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MembershipRole>(MembershipRole.MEMBER);

  const invite = trpc.viewer.teams.inviteMember.useMutation({
    onSuccess: async (result) => {
      showToast(
        t(
          result.status === "invited_existing_user"
            ? "team_invite_sent_existing_user"
            : "team_invite_sent_new_user",
          {
            email,
            interpolation: { escapeValue: false },
          }
        ),
        "success"
      );
      setEmail("");
      await utils.viewer.teams.get.invalidate({ teamId });
    },
  });

  if (roleOptions.length === 0) return null;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    invite.mutate({ teamId, email: email.trim(), role });
  };

  return (
    <form
      onSubmit={onSubmit}
      className="rounded-lg border border-subtle p-6"
      data-testid="invite-member-form">
      <h3 className="mb-4 font-semibold text-emphasis">{t("invite_new_member")}</h3>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="flex-1">
          <TextField
            label={t("email")}
            name="email"
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <div className="sm:w-40">
          <Label htmlFor="invite-role">{t("role")}</Label>
          <Select<RoleOption>
            inputId="invite-role"
            options={roleOptions}
            value={roleOptions.find((option) => option.value === role)}
            onChange={(option) => option && setRole(option.value)}
          />
        </div>
        <Button type="submit" loading={invite.isPending} disabled={!email.trim()}>
          {t("invite")}
        </Button>
      </div>
      {invite.error && (
        <p className="mt-2 text-error text-sm" role="alert">
          {t(invite.error.message)}
        </p>
      )}
    </form>
  );
}
