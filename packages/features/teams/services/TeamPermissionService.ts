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
 * Single source of truth for role-based permission checks. A ".read" permission is open to
 * every role unless the caller narrows it with explicit fallbackRoles (e.g. private team data).
 */
export function isRoleAllowedFor(
  permission: string,
  role: MembershipRole,
  fallbackRoles?: MembershipRole[]
): boolean {
  if (permission.endsWith(".read") && !fallbackRoles) return true;
  return (fallbackRoles ?? DEFAULT_ROLES).includes(role);
}

/**
 * Pending invites never count, so an invited user can't act on the team.
 */
export class TeamPermissionService {
  constructor(private readonly deps: ITeamPermissionServiceDeps) {}

  async checkPermission({
    userId,
    teamId,
    permission,
    fallbackRoles,
  }: TeamPermissionCheck): Promise<boolean> {
    const role = await this.deps.membershipRepository.findAcceptedRoleByUserIdAndTeamId({ userId, teamId });
    if (!role) return false;
    return isRoleAllowedFor(permission, role, fallbackRoles);
  }

  async getTeamIdsWithPermission({
    userId,
    permission,
    fallbackRoles,
  }: Omit<TeamPermissionCheck, "teamId">): Promise<number[]> {
    const memberships = await this.deps.membershipRepository.findAcceptedTeamRolesByUserId({ userId });
    return memberships
      .filter(({ role }) => isRoleAllowedFor(permission, role, fallbackRoles))
      .map(({ teamId }) => teamId);
  }
}
