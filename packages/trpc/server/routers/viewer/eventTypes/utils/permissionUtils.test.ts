import { MembershipRole } from "@calcom/prisma/enums";
import { describe, expect, it } from "vitest";
import { buildTeamPermissionsMap, getTeamPermissions } from "./permissionUtils";

describe("getTeamPermissions", () => {
  it("MEMBER can read but not create, edit or delete", () => {
    expect(getTeamPermissions(MembershipRole.MEMBER)).toEqual({
      canRead: true,
      canCreate: false,
      canEdit: false,
      canDelete: false,
    });
  });

  it.each([MembershipRole.ADMIN, MembershipRole.OWNER])("%s has every permission", (role) => {
    expect(getTeamPermissions(role)).toEqual({
      canRead: true,
      canCreate: true,
      canEdit: true,
      canDelete: true,
    });
  });
});

describe("buildTeamPermissionsMap", () => {
  it("derives permissions per team from the membership role", () => {
    const map = buildTeamPermissionsMap([
      { team: { id: 1 }, role: MembershipRole.MEMBER },
      { team: { id: 2 }, role: MembershipRole.ADMIN },
    ]);

    expect(map.get(1)?.canCreate).toBe(false);
    expect(map.get(2)?.canCreate).toBe(true);
  });

  it("does not raise a team MEMBER to admin permissions because of an org role", () => {
    // The builder only receives the team membership; an org ADMIN who is merely a sub-team MEMBER must stay read-only.
    const map = buildTeamPermissionsMap([{ team: { id: 7 }, role: MembershipRole.MEMBER }]);

    expect(map.get(7)).toEqual({ canRead: true, canCreate: false, canEdit: false, canDelete: false });
  });
});
