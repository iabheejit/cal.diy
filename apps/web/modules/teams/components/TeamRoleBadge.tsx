"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import type { MembershipRole } from "@calcom/prisma/enums";
import { Badge } from "@calcom/ui/components/badge";

const ROLE_VARIANT: Record<MembershipRole, "gray" | "blue" | "purple"> = {
  MEMBER: "gray",
  ADMIN: "blue",
  OWNER: "purple",
};

export function TeamRoleBadge({ role }: { role: MembershipRole }) {
  const { t } = useLocale();
  return <Badge variant={ROLE_VARIANT[role]}>{t(role.toLowerCase())}</Badge>;
}
