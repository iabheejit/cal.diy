"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import type { RouterOutputs } from "@calcom/trpc/react";
import { trpc } from "@calcom/trpc/react";
import { Button } from "@calcom/ui/components/button";
import { EmptyScreen } from "@calcom/ui/components/empty-screen";
import { SkeletonText } from "@calcom/ui/components/skeleton";
import { showToast } from "@calcom/ui/components/toast";
import { revalidateEventTypesList } from "@calcom/web/app/(use-page-wrapper)/(main-nav)/event-types/actions";
import Link from "next/link";
import { TeamRoleBadge } from "../components/TeamRoleBadge";

type TeamsList = RouterOutputs["viewer"]["teams"]["list"];
type TeamRow = TeamsList["teams"][number];
type PendingInvite = TeamsList["pendingInvites"][number];

export default function TeamsListingView() {
  const { data, isPending, error } = trpc.viewer.teams.list.useQuery();

  if (isPending) return <SkeletonText className="h-24 w-full" />;
  if (error) return <p className="text-error text-sm">{error.message}</p>;

  return <TeamsListing teams={data.teams} pendingInvites={data.pendingInvites} />;
}

export function TeamsListing({ teams, pendingInvites }: TeamsList) {
  const { t } = useLocale();
  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 font-semibold text-emphasis">{t("pending_invites")}</h2>
        {pendingInvites.length === 0 ? (
          <p className="text-sm text-subtle">{t("no_pending_invites")}</p>
        ) : (
          <ul className="divide-y divide-subtle rounded-lg border border-subtle">
            {pendingInvites.map((invite) => (
              <PendingInviteRow key={invite.id} invite={invite} />
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-3 font-semibold text-emphasis">{t("my_teams")}</h2>
        {teams.length === 0 ? (
          <EmptyScreen Icon="users" headline={t("no_teams")} description={t("create_team_to_get_started")} />
        ) : (
          <ul className="divide-y divide-subtle rounded-lg border border-subtle">
            {teams.map((team) => (
              <li key={team.id}>
                <Link
                  href={`/settings/teams/${team.id}/profile`}
                  className="flex items-center justify-between gap-4 p-4 hover:bg-cal-muted">
                  <TeamSummary team={team} />
                  <TeamRoleBadge role={team.role} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function TeamSummary({ team }: { team: Pick<TeamRow, "name" | "slug"> }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-medium text-emphasis">{team.name}</p>
      {team.slug && <p className="truncate text-sm text-subtle">/team/{team.slug}</p>}
    </div>
  );
}

function PendingInviteRow({ invite }: { invite: PendingInvite }) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const onSettled = () => utils.viewer.teams.list.invalidate();
  const onError = (err: { message: string }) => showToast(err.message, "error");

  const accept = trpc.viewer.teams.acceptInvite.useMutation({
    onSuccess: () => {
      showToast(t("team_invite_accepted"), "success");
      void revalidateEventTypesList().catch(() => undefined);
    },
    onError,
    onSettled,
  });
  const decline = trpc.viewer.teams.declineInvite.useMutation({
    onSuccess: () => {
      showToast(t("team_invite_declined"), "success");
      void revalidateEventTypesList().catch(() => undefined);
    },
    onError,
    onSettled,
  });
  const busy = accept.isPending || decline.isPending;

  return (
    <li className="flex flex-wrap items-center justify-between gap-4 p-4">
      <div className="flex min-w-0 items-center gap-3">
        <TeamSummary team={invite} />
        <TeamRoleBadge role={invite.role} />
      </div>
      <div className="flex gap-2">
        <Button
          color="secondary"
          disabled={busy}
          loading={decline.isPending}
          onClick={() => decline.mutate({ teamId: invite.id })}>
          {t("decline")}
        </Button>
        <Button
          disabled={busy}
          loading={accept.isPending}
          onClick={() => accept.mutate({ teamId: invite.id })}>
          {t("accept")}
        </Button>
      </div>
    </li>
  );
}
