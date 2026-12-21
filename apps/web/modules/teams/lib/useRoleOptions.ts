import { useLocale } from "@calcom/lib/hooks/useLocale";
import type { MembershipRole } from "@calcom/prisma/enums";

export type RoleOption = { label: string; value: MembershipRole };

/** Select options for the given roles, labelled with their translated names. */
export function useRoleOptions(roles: MembershipRole[]): RoleOption[] {
  const { t } = useLocale();
  return roles.map((role) => ({ label: t(role.toLowerCase()), value: role }));
}
