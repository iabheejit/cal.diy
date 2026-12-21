import { getTeamPermissionService } from "@calcom/features/teams/di/TeamPermissionService.container";

export async function canViewPrivateTeamMembers({
  userId,
  teamId,
}: {
  userId: number | undefined;
  teamId: number | null;
}): Promise<boolean> {
  if (!userId || !teamId) return false;
  return getTeamPermissionService().checkPermission({ userId, teamId, permission: "team.read" });
}

export function maskPrivateTeamMembers<TUser, THost>({
  isPrivateTeam,
  canView,
  users,
  hosts,
  subsetOfHosts,
}: {
  isPrivateTeam: boolean;
  canView: boolean;
  users: TUser[];
  hosts: THost[] | undefined;
  subsetOfHosts: THost[];
}) {
  if (!isPrivateTeam || canView) return { users, hosts, subsetOfHosts };
  return {
    users: [] as TUser[],
    hosts: hosts ? ([] as THost[]) : undefined,
    subsetOfHosts: [] as THost[],
  };
}
