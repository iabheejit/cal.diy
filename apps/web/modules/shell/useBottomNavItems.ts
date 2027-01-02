import { IS_DUB_REFERRALS_ENABLED } from "@calcom/lib/constants";
import posthog from "posthog-js";
import type { NavigationItemType } from "./navigation/NavigationItem";

// Apps has no main menu entry of its own and is reached through Settings, so it highlights Settings.
// Team settings highlight Teams instead.
export const isSettingsPath = (pathname: string | null) => {
  if (!pathname) return false;
  if (pathname.startsWith("/settings/teams")) return false;
  return pathname.startsWith("/settings") || pathname.startsWith("/apps");
};

export function useBottomNavItems(): NavigationItemType[] {
  return [
    IS_DUB_REFERRALS_ENABLED
      ? {
          name: "referral_text",
          href: "/refer",
          icon: "gift",
          onClick: () => {
            posthog.capture("refer_and_earn_clicked");
          },
        }
      : null,

    {
      name: "connections",
      href: "/connections",
      icon: "link",
      isCurrent: ({ pathname }: { pathname: string | null }) => pathname === "/connections",
    },
    {
      name: "settings",
      href: "/settings/my-account/profile",
      icon: "settings",
      isCurrent: ({ pathname }: { pathname: string | null }) => isSettingsPath(pathname),
    },
  ].filter(Boolean) as NavigationItemType[];
}
