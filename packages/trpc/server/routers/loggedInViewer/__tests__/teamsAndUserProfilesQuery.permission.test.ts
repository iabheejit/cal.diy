import { TeamPermissionService } from "@calcom/features/teams/services/TeamPermissionService";
import type { PrismaClient } from "@calcom/prisma";
import { MembershipRole } from "@calcom/prisma/enums";
import { describe, expect, it, vi } from "vitest";
import { teamsAndUserProfilesQuery } from "../teamsAndUserProfilesQuery.handler";

const USER = 1;

const roleByTeam = new Map<number, MembershipRole>([
  [10, MembershipRole.OWNER],
  [11, MembershipRole.ADMIN],
  [12, MembershipRole.MEMBER],
]);

const realService = new TeamPermissionService({
  membershipRepository: {
    findAcceptedRoleByUserIdAndTeamId: async ({ teamId }) => roleByTeam.get(teamId) ?? null,
    findAcceptedTeamRolesByUserId: async () =>
      Array.from(roleByTeam.entries()).map(([teamId, role]) => ({ teamId, role })),
  },
});

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({
  getTeamPermissionService: () => realService,
}));

const teamRow = (id: number) => ({
  role: roleByTeam.get(id) as MembershipRole,
  team: {
    id,
    isOrganization: false,
    logoUrl: null,
    name: `Team ${id}`,
    slug: `team-${id}`,
    metadata: null,
    parentId: null,
    parent: null,
    members: [],
  },
});

const run = (input: Parameters<typeof teamsAndUserProfilesQuery>[0]["input"]) => {
  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue({
        id: USER,
        name: "U",
        username: "u",
        avatarUrl: null,
        teams: [teamRow(10), teamRow(11), teamRow(12)],
      }),
    },
  } as unknown as PrismaClient;
  return teamsAndUserProfilesQuery({
    ctx: { user: { id: USER } as Parameters<typeof teamsAndUserProfilesQuery>[0]["ctx"]["user"], prisma },
    input,
  });
};

describe("teamsAndUserProfilesQuery withPermission", () => {
  it("keeps only teams where the permission holds, and marks them writable", async () => {
    const profiles = await run({
      withPermission: {
        permission: "webhook.create",
        fallbackRoles: [MembershipRole.ADMIN, MembershipRole.OWNER],
      },
    });
    expect(profiles.filter((p) => p.teamId !== null).map((p) => [p.teamId, p.readOnly])).toEqual([
      [10, false],
      [11, false],
    ]);
  });

  it("drops every team when the fallback roles exclude all of the caller's roles", async () => {
    const profiles = await run({
      withPermission: { permission: "webhook.create", fallbackRoles: [MembershipRole.OWNER] },
    });
    expect(profiles.map((p) => p.teamId)).toEqual([null, 10]);
  });

  it("falls back to role-based readOnly without withPermission", async () => {
    const profiles = await run({});
    expect(profiles.filter((p) => p.teamId !== null).map((p) => [p.teamId, p.readOnly])).toEqual([
      [10, false],
      [11, false],
      [12, true],
    ]);
  });
});
