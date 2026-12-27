import { useBottomNavItems } from "../useBottomNavItems";
import type { NavigationItemType } from "./NavigationItem";

export function useMobileMoreItems(): NavigationItemType[] {
  const bottomNavItems = useBottomNavItems();

  return [
    { name: "app_store", href: "/apps", icon: "grid-3x3" },
    { name: "installed_apps", href: "/apps/installed/calendar", icon: "blocks" },
    ...bottomNavItems,
  ];
}
