import type { MembershipRepository } from "@calcom/features/membership/repositories/MembershipRepository";
import { MembershipRole } from "@calcom/prisma/enums";

export interface ITeamPermissionServiceDeps {
  membershipRepository: Pick<
    MembershipRepository,
    "findAcceptedRoleByUserIdAndTeamId" | "findAcceptedTeamRolesByUserId"
  >;
}

export type TeamPermissionCheck = {
  userId: number;
  teamId: number;
  permission: string;
  fallbackRoles?: MembershipRole[];
};

const DEFAULT_ROLES: MembershipRole[] = [MembershipRole.ADMIN, MembershipRole.OWNER];

/**
 * Read permissions are open to every accepted member; anything else needs one of the
 * fallback roles. Pending invites never count, so an invited user can't act on the team.
 */
export class TeamPermissionService {
  constructor(private readonly deps: ITeamPermissionServiceDeps) {}

  async checkPermission({
    userId,
    teamId,
    permission,
    fallbackRoles = DEFAULT_ROLES,
  }: TeamPermissionCheck): Promise<boolean> {
    const role = await this.deps.membershipRepository.findAcceptedRoleByUserIdAndTeamId({ userId, teamId });
    if (!role) return false;
    return this.isRoleAllowed(role, permission, fallbackRoles);
  }

  async hasPermission(params: TeamPermissionCheck): Promise<boolean> {
    return this.checkPermission(params);
  }

  async getTeamIdsWithPermission({
    userId,
    permission,
    fallbackRoles = DEFAULT_ROLES,
  }: Omit<TeamPermissionCheck, "teamId">): Promise<number[]> {
    const memberships = await this.deps.membershipRepository.findAcceptedTeamRolesByUserId({ userId });
    return memberships
      .filter(({ role }) => this.isRoleAllowed(role, permission, fallbackRoles))
      .map(({ teamId }) => teamId);
  }

  private isRoleAllowed(role: MembershipRole, permission: string, fallbackRoles: MembershipRole[]): boolean {
    if (permission.endsWith(".read")) return true;
    return fallbackRoles.includes(role);
  }
}
