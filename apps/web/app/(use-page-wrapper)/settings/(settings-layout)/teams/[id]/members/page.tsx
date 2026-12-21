import type { PageProps } from "app/_types";
import { _generateMetadata } from "app/_utils";
import { loadTeamSettingsPage } from "~/teams/lib/loadTeamSettingsPage";
import TeamMembersView from "~/teams/views/team-members-view";

export const generateMetadata = async ({ params }: { params: Promise<{ id: string }> }) =>
  await _generateMetadata(
    (t) => t("team_members"),
    (t) => t("team_members_description"),
    undefined,
    undefined,
    `/settings/teams/${(await params).id}/members`
  );

const Page = async ({ params }: PageProps) => {
  const { id } = await params;
  const rawTeamId = typeof id === "string" ? id : "";
  const { teamId, viewerId, role } = await loadTeamSettingsPage({
    rawTeamId,
    path: `/settings/teams/${rawTeamId}/members`,
  });

  return <TeamMembersView teamId={teamId} viewerId={viewerId} initialRole={role} />;
};

export default Page;
