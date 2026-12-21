import type { VerticalTabItemProps } from "@calcom/ui/components/navigation/tabs/VerticalTabItem";

export const TEAMS_SETTINGS_HREF = "/settings/teams";

type TeamForSettingsTab = { id: number; name: string };

// Team names are user-supplied, so they must bypass i18n lookup (a name like "billing" or "a.b:c"
// would otherwise be treated as a translation key).
export function buildTeamSettingsTabChildren(
  teams: readonly TeamForSettingsTab[] | undefined
): VerticalTabItemProps[] {
  return (teams ?? []).map((team) => ({
    name: team.name,
    href: `${TEAMS_SETTINGS_HREF}/${team.id}/profile`,
    skipTranslation: true,
    trackingMetadata: { section: "teams", page: "team_profile" },
  }));
}
