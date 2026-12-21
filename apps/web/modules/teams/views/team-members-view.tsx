"use client";

import SettingsHeader from "@calcom/features/settings/appDir/SettingsHeader";
import { hasAtLeastRole } from "@calcom/features/teams/lib/teamRoles";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { MembershipRole } from "@calcom/prisma/enums";
import { trpc } from "@calcom/trpc/react";
import { Button } from "@calcom/ui/components/button";
import { SkeletonText } from "@calcom/ui/components/skeleton";
import { showToast } from "@calcom/ui/components/toast";
import { revalidateEventTypesList } from "@calcom/web/app/(use-page-wrapper)/(main-nav)/event-types/actions";
import { useRouter } from "next/navigation";
import { InviteMemberForm } from "../components/InviteMemberForm";
import { MemberRow } from "../components/MemberRow";
import { TeamSettingsTabs } from "../components/TeamSettingsTabs";

type Props = { teamId: number; viewerId: number; initialRole: MembershipRole };

export default function TeamMembersView({ teamId, viewerId, initialRole }: Props) {
  const { t, i18n } = useLocale();
  const router = useRouter();
  const utils = trpc.useUtils();
  const { data, isPending, error } = trpc.viewer.teams.get.useQuery({ teamId });
  const role = data?.role ?? initialRole;

  const refresh = () => utils.viewer.teams.get.invalidate({ teamId });
  const onError = (err: { message: string }) => showToast(err.message, "error");

  // Remove/leave/role-change errors render inline next to the control, so they skip the toast.
  const changeRole = trpc.viewer.teams.changeMemberRole.useMutation({ onSuccess: refresh });
  const removeMember = trpc.viewer.teams.removeMember.useMutation({
    onSuccess: async () => {
      showToast(t("member_removed"), "success");
      await refresh();
    },
  });
  const leave = trpc.viewer.teams.leave.useMutation({
    onSuccess: async () => {
      await utils.viewer.teams.list.invalidate();
      await revalidateEventTypesList().catch(() => undefined);
      router.push("/teams");
    },
  });
  const cancelSignup = trpc.viewer.teams.cancelPendingSignup.useMutation({ onSuccess: refresh, onError });
  const busy = changeRole.isPending || removeMember.isPending || leave.isPending;

  return (
    <SettingsHeader title={data?.team.name ?? t("team_members")} description={t("team_members_description")}>
      <TeamSettingsTabs teamId={teamId} />
      <div className="mt-6 space-y-6">
        {isPending && <SkeletonText className="h-40 w-full" />}
        {error && <p className="text-error text-sm">{error.message}</p>}
        {data && (
          <>
            {hasAtLeastRole(role, MembershipRole.ADMIN) && (
              <InviteMemberForm teamId={teamId} actorRole={role} />
            )}

            <ul className="divide-y divide-subtle rounded-lg border border-subtle">
              {data.members.map((member) => (
                <MemberRow
                  key={member.id}
                  member={member}
                  actorRole={role}
                  isSelf={member.id === viewerId}
                  isPending={busy}
                  roleError={
                    changeRole.error && changeRole.variables?.memberUserId === member.id
                      ? changeRole.error.message
                      : undefined
                  }
                  onChangeRole={(newRole) =>
                    changeRole.mutate({ teamId, memberUserId: member.id, role: newRole })
                  }
                  onRemove={() => removeMember.mutateAsync({ teamId, memberUserId: member.id })}
                  onLeave={() => leave.mutateAsync({ teamId })}
                />
              ))}
            </ul>

            {data.pendingSignups.length > 0 && (
              <section>
                <h3 className="mb-3 font-semibold text-emphasis">{t("pending_signups")}</h3>
                <ul className="divide-y divide-subtle rounded-lg border border-subtle">
                  {data.pendingSignups.map((signup) => (
                    <li key={signup.email} className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-emphasis">{signup.email}</p>
                        <p className="text-sm text-subtle">
                          {t("invite_expires_on", {
                            date: new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium" }).format(
                              new Date(signup.expires)
                            ),
                            interpolation: { escapeValue: false },
                          })}
                        </p>
                      </div>
                      <Button
                        color="secondary"
                        loading={cancelSignup.isPending && cancelSignup.variables?.email === signup.email}
                        onClick={() => cancelSignup.mutate({ teamId, email: signup.email })}>
                        {t("cancel_invite")}
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </SettingsHeader>
  );
}
