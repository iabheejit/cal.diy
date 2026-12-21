import { isRoleAllowedFor } from "@calcom/features/teams/services/TeamPermissionService";
import type { Membership, Team } from "@calcom/prisma/client";
import { MembershipRole } from "@calcom/prisma/enums";

type TeamMembershipWithTeam = Membership & {
  team: Team & {
    parent?: {
      id: number;
      name: string;
      slug: string | null;
      logoUrl: string | null;
      parentId: number | null;
      metadata: any;
    } | null;
  };
};

const EVENT_TYPE_READ_ROLES: MembershipRole[] = [
  MembershipRole.ADMIN,
  MembershipRole.OWNER,
  MembershipRole.MEMBER,
];

export class TeamAccessUseCase {
  // The membership role is already loaded, so no per-team permission lookups are needed.
  async filterTeamsByEventTypeReadPermission(
    memberships: TeamMembershipWithTeam[]
  ): Promise<TeamMembershipWithTeam[]> {
    return memberships.filter(
      (membership) =>
        !membership.team.isOrganization &&
        membership.accepted &&
        isRoleAllowedFor("eventType.read", membership.role, EVENT_TYPE_READ_ROLES)
    );
  }
}
