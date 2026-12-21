import { MembershipRole } from "@calcom/prisma/enums";
import { describe, expect, it } from "vitest";
import { buildTeamPermissionsMap, getTeamPermissions } from "./permissionUtils";

describe("getTeamPermissions", () => {
  it("MEMBER can read but not create, edit or delete", async () => {
    expect(await getTeamPermissions(1, 10, MembershipRole.MEMBER)).toEqual({
      canRead: true,
      canCreate: false,
      canEdit: false,
      canDelete: false,
    });
  });

  it.each([MembershipRole.ADMIN, MembershipRole.OWNER])("%s has every permission", async (role) => {
    expect(await getTeamPermissions(1, 10, role)).toEqual({
      canRead: true,
      canCreate: true,
      canEdit: true,
      canDelete: true,
    });
  });
});

describe("buildTeamPermissionsMap", () => {
  it("derives permissions per team from the membership role", async () => {
    const map = await buildTeamPermissionsMap(
      [
        { team: { id: 1 }, role: MembershipRole.MEMBER },
        { team: { id: 2 }, role: MembershipRole.ADMIN },
      ],
      [],
      99
    );

    expect(map.get(1)?.canCreate).toBe(false);
    expect(map.get(2)?.canCreate).toBe(true);
  });
});
