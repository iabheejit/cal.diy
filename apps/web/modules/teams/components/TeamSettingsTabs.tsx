"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import { HorizontalTabs } from "@calcom/ui/components/navigation";

export function TeamSettingsTabs({ teamId }: { teamId: number }) {
  const { t } = useLocale();
  return (
    <HorizontalTabs
      tabs={[
        { name: t("profile"), href: `/settings/teams/${teamId}/profile` },
        { name: t("members"), href: `/settings/teams/${teamId}/members` },
      ]}
    />
  );
}
