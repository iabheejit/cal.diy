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
