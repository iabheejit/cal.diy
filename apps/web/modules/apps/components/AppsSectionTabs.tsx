import type { HorizontalTabItemProps } from "@calcom/ui/components/navigation";
import { HorizontalTabs } from "@calcom/ui/components/navigation";

const tabs: HorizontalTabItemProps[] = [
  {
    name: "app_store",
    href: "/apps",
    // Without this "/apps" also matches every installed apps url.
    matchFullPath: true,
  },
  {
    name: "installed_apps",
    href: "/apps/installed",
  },
];

export function AppsSectionTabs() {
  return <HorizontalTabs tabs={tabs} />;
}
