import { MembershipRole } from "@calcom/prisma/enums";

const ROLE_RANK: Record<MembershipRole, number> = {
  [MembershipRole.MEMBER]: 1,
  [MembershipRole.ADMIN]: 2,
  [MembershipRole.OWNER]: 3,
};

export function hasAtLeastRole(role: MembershipRole, required: MembershipRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[required];
}

/**
 * Owners can manage anyone. Admins can only manage plain members, so two admins
 * can't demote or remove each other.
 */
export function canManageMember(actorRole: MembershipRole, targetRole: MembershipRole): boolean {
  if (actorRole === MembershipRole.OWNER) return true;
  if (actorRole === MembershipRole.ADMIN) return targetRole === MembershipRole.MEMBER;
  return false;
}

/** Only owners can hand out the owner role; admins can grant up to admin. */
export function canAssignRole(actorRole: MembershipRole, role: MembershipRole): boolean {
  if (actorRole === MembershipRole.OWNER) return true;
  if (actorRole === MembershipRole.ADMIN) return role !== MembershipRole.OWNER;
  return false;
}

export type MemberActions = {
  canChangeRole: boolean;
  canRemove: boolean;
  canLeave: boolean;
  assignableRoles: MembershipRole[];
};

const ALL_ROLES: MembershipRole[] = [MembershipRole.MEMBER, MembershipRole.ADMIN, MembershipRole.OWNER];

/** What the UI may offer on one member row. The server enforces the same rules. */
export function getMemberActions({
  actorRole,
  targetRole,
  isSelf,
}: {
  actorRole: MembershipRole;
  targetRole: MembershipRole;
  isSelf: boolean;
}): MemberActions {
  if (isSelf) {
    return { canChangeRole: false, canRemove: false, canLeave: true, assignableRoles: [] };
  }
  const canManage = canManageMember(actorRole, targetRole);
  return {
    canChangeRole: canManage,
    canRemove: canManage,
    canLeave: false,
    assignableRoles: canManage ? ALL_ROLES.filter((role) => canAssignRole(actorRole, role)) : [],
  };
}

/** Roles an actor may pick when inviting someone new. */
export function getInvitableRoles(actorRole: MembershipRole): MembershipRole[] {
  if (!hasAtLeastRole(actorRole, MembershipRole.ADMIN)) return [];
  return ALL_ROLES.filter((role) => canAssignRole(actorRole, role));
}
