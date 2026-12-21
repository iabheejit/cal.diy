import { isRoleAllowedFor } from "@calcom/features/teams/services/TeamPermissionService";
import { MembershipRole } from "@calcom/prisma/enums";

export interface TeamPermissions {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canRead: boolean;
}

export interface MembershipWithRole {
  teamId: number;
  membershipRole: MembershipRole;
}

const MEMBERSHIP_HIERARCHY: Record<MembershipRole, number> = {
  [MembershipRole.MEMBER]: 1,
  [MembershipRole.ADMIN]: 2,
  [MembershipRole.OWNER]: 3,
};

export function hasHigherPrivilege(role1: MembershipRole, role2: MembershipRole): boolean {
  return MEMBERSHIP_HIERARCHY[role1] > MEMBERSHIP_HIERARCHY[role2];
}

export function getEffectiveRole(
  orgMembership: MembershipRole | undefined,
  membershipRole: MembershipRole
): MembershipRole {
  return orgMembership && hasHigherPrivilege(orgMembership, membershipRole) ? orgMembership : membershipRole;
}

const ALL_ROLES: MembershipRole[] = [MembershipRole.MEMBER, MembershipRole.ADMIN, MembershipRole.OWNER];
const MANAGE_ROLES: MembershipRole[] = [MembershipRole.ADMIN, MembershipRole.OWNER];

export function getTeamPermissions(role: MembershipRole): TeamPermissions {
  return {
    canRead: isRoleAllowedFor("eventType.read", role, ALL_ROLES),
    canCreate: isRoleAllowedFor("eventType.create", role, MANAGE_ROLES),
    canEdit: isRoleAllowedFor("eventType.update", role, MANAGE_ROLES),
    canDelete: isRoleAllowedFor("eventType.delete", role, MANAGE_ROLES),
  };
}

// Based on the team membership alone: the server checks (createEventPbacProcedure, create handler)
// ignore org roles, so the UI flags must not grant more than the server will accept.
export function buildTeamPermissionsMap(
  memberships: Array<{ team: { id: number }; role: MembershipRole }>
): Map<number, TeamPermissions> {
  return new Map(memberships.map((membership) => [membership.team.id, getTeamPermissions(membership.role)]));
}
