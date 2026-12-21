import { describe, expect, it } from "vitest";
import { buildTeamSettingsTabChildren } from "./buildTeamSettingsTabChildren";

describe("buildTeamSettingsTabChildren", () => {
  it("returns an empty array when teams is undefined or empty", () => {
    expect(buildTeamSettingsTabChildren(undefined)).toEqual([]);
    expect(buildTeamSettingsTabChildren([])).toEqual([]);
  });

  it.each(["billing", "a.b:c"])("keeps team name %j verbatim and skips translation", (name) => {
    const [child] = buildTeamSettingsTabChildren([{ id: 7, name }]);
    expect(child).toEqual({
      name,
      href: "/settings/teams/7/profile",
      skipTranslation: true,
      trackingMetadata: { section: "teams", page: "team_profile" },
    });
  });

  it("preserves order and builds one child per team", () => {
    const children = buildTeamSettingsTabChildren([
      { id: 1, name: "A" },
      { id: 2, name: "B" },
    ]);
    expect(children.map((c) => c.href)).toEqual(["/settings/teams/1/profile", "/settings/teams/2/profile"]);
  });
});
