import type { ITeamPermissionServiceDeps } from "@calcom/features/teams/services/TeamPermissionService";
import { MembershipRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { canViewPrivateTeamMembers, maskPrivateTeamMembers } from "./privateTeamVisibility";

const memberships = vi.hoisted(() => new Map<string, { role: MembershipRole; accepted: boolean }>());

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", async () => {
  const { TeamPermissionService } = await import("@calcom/features/teams/services/TeamPermissionService");
  const membershipRepository: ITeamPermissionServiceDeps["membershipRepository"] = {
    findAcceptedRoleByUserIdAndTeamId: async ({ userId, teamId }) => {
      const row = memberships.get(`${userId}:${teamId}`);
      return row?.accepted ? row.role : null;
    },
    findAcceptedTeamRolesByUserId: async () => [],
  };
  return { getTeamPermissionService: () => new TeamPermissionService({ membershipRepository }) };
});

describe("private team visibility", () => {
  beforeEach(() => {
    memberships.clear();
    memberships.set("1:10", { role: MembershipRole.MEMBER, accepted: true });
    memberships.set("2:10", { role: MembershipRole.MEMBER, accepted: false });
  });

  it("lets an accepted member of any role view members", async () => {
    await expect(canViewPrivateTeamMembers({ userId: 1, teamId: 10 })).resolves.toBe(true);
  });

  it("denies signed-in non-members, pending invitees and anonymous viewers", async () => {
    await expect(canViewPrivateTeamMembers({ userId: 3, teamId: 10 })).resolves.toBe(false);
    await expect(canViewPrivateTeamMembers({ userId: 2, teamId: 10 })).resolves.toBe(false);
    await expect(canViewPrivateTeamMembers({ userId: undefined, teamId: 10 })).resolves.toBe(false);
  });

  const lists = { users: ["u"], hosts: ["h"], subsetOfHosts: ["h"] };

  it("masks users and hosts of a private team for non-members", async () => {
    const canView = await canViewPrivateTeamMembers({ userId: 3, teamId: 10 });
    expect(maskPrivateTeamMembers({ isPrivateTeam: true, canView, ...lists })).toEqual({
      users: [],
      hosts: [],
      subsetOfHosts: [],
    });
  });

  it("keeps lists for members and for public teams", async () => {
    const canView = await canViewPrivateTeamMembers({ userId: 1, teamId: 10 });
    expect(maskPrivateTeamMembers({ isPrivateTeam: true, canView, ...lists })).toEqual(lists);
    expect(maskPrivateTeamMembers({ isPrivateTeam: false, canView: false, ...lists })).toEqual(lists);
  });
});
