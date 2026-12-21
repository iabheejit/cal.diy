import type { PageProps } from "app/_types";
import { _generateMetadata } from "app/_utils";
import { loadTeamSettingsPage } from "~/teams/lib/loadTeamSettingsPage";
import TeamProfileView from "~/teams/views/team-profile-view";

export const generateMetadata = async ({ params }: { params: Promise<{ id: string }> }) =>
  await _generateMetadata(
    (t) => t("team_profile"),
    (t) => t("team_profile_description"),
    undefined,
    undefined,
    `/settings/teams/${(await params).id}/profile`
  );

const Page = async ({ params }: PageProps) => {
  const { id } = await params;
  const rawTeamId = typeof id === "string" ? id : "";
  const { teamId, viewerId, role } = await loadTeamSettingsPage({
    rawTeamId,
    path: `/settings/teams/${rawTeamId}/profile`,
  });

  return <TeamProfileView teamId={teamId} viewerId={viewerId} initialRole={role} />;
};

export default Page;
