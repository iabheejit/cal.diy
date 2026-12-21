import type { ITeamPermissionServiceDeps } from "@calcom/features/teams/services/TeamPermissionService";
import type { PrismaClient } from "@calcom/prisma";
import { MembershipRole } from "@calcom/prisma/enums";
import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getUserEventGroups } from "../getUserEventGroups.handler";

// Mock dependencies
vi.mock("@calcom/lib/checkRateLimitAndThrowError", () => ({
  checkRateLimitAndThrowError: vi.fn(),
}));

const { mockFindAllByUpIdIncludeTeam, MockMembershipRepository } = vi.hoisted(() => {
  const mockFindAllByUpIdIncludeTeam = vi.fn();
  const mockFindUniqueByUserIdAndTeamId = vi.fn();

  class MockMembershipRepository {
    static findAllByUpIdIncludeTeam = mockFindAllByUpIdIncludeTeam;
    findUniqueByUserIdAndTeamId = mockFindUniqueByUserIdAndTeamId;
  }

  return { mockFindAllByUpIdIncludeTeam, MockMembershipRepository };
});

vi.mock("@calcom/features/membership/repositories/MembershipRepository", () => ({
  MembershipRepository: MockMembershipRepository,
}));

vi.mock("@calcom/features/profile/repositories/ProfileRepository", () => ({
  ProfileRepository: {
    findByUpIdWithAuth: vi.fn(),
  },
}));

const mockFilterTeamsByEventTypeReadPermission = vi.fn();

vi.mock("../teamAccessUseCase", () => ({
  TeamAccessUseCase: vi.fn().mockImplementation(function () {
    return {
      filterTeamsByEventTypeReadPermission: mockFilterTeamsByEventTypeReadPermission,
    };
  }),
}));

const { rolesByTeam } = vi.hoisted(() => ({ rolesByTeam: new Map<number, MembershipRole>() }));

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", async () => {
  const { TeamPermissionService } = await import("@calcom/features/teams/services/TeamPermissionService");
  const membershipRepository: ITeamPermissionServiceDeps["membershipRepository"] = {
    findAcceptedRoleByUserIdAndTeamId: async ({ teamId }) => rolesByTeam.get(teamId) ?? null,
    findAcceptedTeamRolesByUserId: async () =>
      [...rolesByTeam.entries()].map(([teamId, role]) => ({ teamId, role })),
  };
  return {
    getTeamPermissionService: () => new TeamPermissionService({ membershipRepository }),
  };
});

vi.mock("@calcom/lib/getAvatarUrl", () => ({
  getUserAvatarUrl: vi.fn().mockReturnValue("https://avatar.com/user.jpg"),
}));

vi.mock("@calcom/lib/defaultAvatarImage", () => ({
  getPlaceholderAvatar: vi.fn().mockReturnValue("https://avatar.com/placeholder.jpg"),
}));

describe("getUserEventGroups", () => {
  const mockUser = {
    id: 1,
    profile: {
      upId: "user-123",
    },
  } as unknown as NonNullable<Parameters<typeof getUserEventGroups>[0]["ctx"]["user"]>;

  const mockProfile = {
    id: 1,
    username: "testuser",
    name: "Test User",
    avatarUrl: null,
    organizationId: null,
    organization: null,
  } as unknown as NonNullable<
    Awaited<
      ReturnType<
        typeof import("@calcom/features/profile/repositories/ProfileRepository").ProfileRepository.findByUpIdWithAuth
      >
    >
  >;

  const mockCtx = {
    user: mockUser,
    prisma: {} as PrismaClient,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    rolesByTeam.clear();
  });

  describe("Basic functionality", () => {
    it("should throw TRPCError when profile is not found", async () => {
      const { ProfileRepository } = await import("@calcom/features/profile/repositories/ProfileRepository");
      vi.mocked(ProfileRepository.findByUpIdWithAuth).mockResolvedValue(null);

      await expect(
        getUserEventGroups({
          ctx: mockCtx,
          input: null,
        })
      ).rejects.toThrow(TRPCError);
    });

    it("should return user event groups when no filters are applied", async () => {
      const { ProfileRepository } = await import("@calcom/features/profile/repositories/ProfileRepository");

      vi.mocked(ProfileRepository.findByUpIdWithAuth).mockResolvedValue(mockProfile);
      mockFindAllByUpIdIncludeTeam.mockResolvedValue([]);
      mockFilterTeamsByEventTypeReadPermission.mockResolvedValue([]);

      const result = await getUserEventGroups({
        ctx: mockCtx,
        input: null,
      });

      expect(result).toHaveProperty("eventTypeGroups");
      expect(result).toHaveProperty("profiles");
      expect(result.eventTypeGroups).toHaveLength(1);
      expect(result.eventTypeGroups[0]).toMatchObject({
        teamId: null,
        membershipRole: null,
        profile: {
          slug: "testuser",
          name: "Test User",
        },
      });
    });
  });

  describe("Team memberships", () => {
    it("should include team events when team memberships exist", async () => {
      const { ProfileRepository } = await import("@calcom/features/profile/repositories/ProfileRepository");

      const mockTeamMembership = {
        id: 1,
        teamId: 100,
        userId: 1,
        accepted: true,
        role: MembershipRole.MEMBER,
        customRoleId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        team: {
          id: 100,
          name: "Test Team",
          slug: "test-team",
          logoUrl: null,
          parentId: null,
          parent: null,
          metadata: {},
        },
      } as unknown as NonNullable<
        Awaited<
          ReturnType<
            typeof import("@calcom/features/membership/repositories/MembershipRepository").MembershipRepository.findAllByUpIdIncludeTeam
          >
        >
      >[0];

      vi.mocked(ProfileRepository.findByUpIdWithAuth).mockResolvedValue(mockProfile);
      mockFindAllByUpIdIncludeTeam.mockResolvedValue([mockTeamMembership]);
      mockFilterTeamsByEventTypeReadPermission.mockResolvedValue([mockTeamMembership]);

      const result = await getUserEventGroups({
        ctx: mockCtx,
        input: null,
      });

      expect(result.eventTypeGroups).toHaveLength(2); // User + Team
      expect(result.eventTypeGroups[1]).toMatchObject({
        teamId: 100,
        profile: {
          name: "Test Team",
          slug: "team/test-team",
        },
      });
    });
  });

  describe("Permissions", () => {
    const makeMembership = (teamId: number, role: MembershipRole, accepted: boolean) =>
      ({
        id: teamId,
        teamId,
        userId: 1,
        accepted,
        role,
        customRoleId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        team: {
          id: teamId,
          name: `Team ${teamId}`,
          slug: `team-${teamId}`,
          logoUrl: null,
          parentId: null,
          parent: null,
          metadata: {},
        },
      }) as unknown as NonNullable<
        Awaited<
          ReturnType<
            typeof import("@calcom/features/membership/repositories/MembershipRepository").MembershipRepository.findAllByUpIdIncludeTeam
          >
        >
      >[0];

    it("returns personal + accepted teams only, with create permission for ADMIN/OWNER only", async () => {
      const { ProfileRepository } = await import("@calcom/features/profile/repositories/ProfileRepository");

      const memberTeam = makeMembership(100, MembershipRole.MEMBER, true);
      const adminTeam = makeMembership(200, MembershipRole.ADMIN, true);
      const pendingTeam = makeMembership(300, MembershipRole.ADMIN, false);
      rolesByTeam.set(100, MembershipRole.MEMBER);
      rolesByTeam.set(200, MembershipRole.ADMIN);

      vi.mocked(ProfileRepository.findByUpIdWithAuth).mockResolvedValue(mockProfile);
      // Mirrors the repository: the handler asks for accepted memberships only.
      mockFindAllByUpIdIncludeTeam.mockImplementation(
        async (_lookup: unknown, opts: { where?: { accepted?: boolean } }) =>
          [memberTeam, adminTeam, pendingTeam].filter(
            (m) => opts?.where?.accepted === undefined || m.accepted === opts.where.accepted
          )
      );
      mockFilterTeamsByEventTypeReadPermission.mockImplementation(
        async (memberships: unknown[]) => memberships
      );

      const result = await getUserEventGroups({ ctx: mockCtx, input: null });

      expect(mockFindAllByUpIdIncludeTeam).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ where: { accepted: true } })
      );
      expect(result.eventTypeGroups).toHaveLength(3);
      expect(result.eventTypeGroups.map((group) => group.teamId)).toEqual([null, 100, 200]);
      expect(result.teamPermissions[100]).toEqual({ canCreateEventType: false });
      expect(result.teamPermissions[200]).toEqual({ canCreateEventType: true });
      expect(result.teamPermissions[300]).toBeUndefined();
    });

    it("does not grant profile-level create/edit to an org ADMIN who is only a MEMBER of the sub-team", async () => {
      const { ProfileRepository } = await import("@calcom/features/profile/repositories/ProfileRepository");

      const orgMembership = makeMembership(900, MembershipRole.ADMIN, true);
      const base = makeMembership(100, MembershipRole.MEMBER, true);
      const subTeamMembership = { ...base, team: { ...base.team, parentId: 900 } };
      rolesByTeam.set(100, MembershipRole.MEMBER);

      vi.mocked(ProfileRepository.findByUpIdWithAuth).mockResolvedValue(mockProfile);
      mockFindAllByUpIdIncludeTeam.mockResolvedValue([orgMembership, subTeamMembership]);
      mockFilterTeamsByEventTypeReadPermission.mockResolvedValue([subTeamMembership]);

      const result = await getUserEventGroups({ ctx: mockCtx, input: null });

      const subTeamProfile = result.profiles.find((profile) => profile.teamId === 100);
      expect(subTeamProfile).toMatchObject({ canCreateEventTypes: false, canUpdateEventTypes: false });
      expect(result.teamPermissions[100]).toEqual({ canCreateEventType: false });
    });

    it("grants create permission to an OWNER", async () => {
      const { ProfileRepository } = await import("@calcom/features/profile/repositories/ProfileRepository");

      const ownerTeam = makeMembership(400, MembershipRole.OWNER, true);
      rolesByTeam.set(400, MembershipRole.OWNER);

      vi.mocked(ProfileRepository.findByUpIdWithAuth).mockResolvedValue(mockProfile);
      mockFindAllByUpIdIncludeTeam.mockResolvedValue([ownerTeam]);
      mockFilterTeamsByEventTypeReadPermission.mockResolvedValue([ownerTeam]);

      const result = await getUserEventGroups({ ctx: mockCtx, input: null });

      expect(result.teamPermissions[400]).toEqual({ canCreateEventType: true });
    });
  });

  describe("Organization handling", () => {
    it("should handle organization locked event types", async () => {
      const { ProfileRepository } = await import("@calcom/features/profile/repositories/ProfileRepository");

      const mockProfileWithOrg = {
        ...mockProfile,
        organization: {
          organizationSettings: {
            lockEventTypeCreationForUsers: true,
          },
        },
      } as unknown as NonNullable<
        Awaited<
          ReturnType<
            typeof import("@calcom/features/profile/repositories/ProfileRepository").ProfileRepository.findByUpIdWithAuth
          >
        >
      >;

      vi.mocked(ProfileRepository.findByUpIdWithAuth).mockResolvedValue(mockProfileWithOrg);
      mockFindAllByUpIdIncludeTeam.mockResolvedValue([]);
      mockFilterTeamsByEventTypeReadPermission.mockResolvedValue([]);

      const result = await getUserEventGroups({
        ctx: mockCtx,
        input: null,
      });

      expect(result.eventTypeGroups[0].profile.eventTypesLockedByOrg).toBe(true);
    });
  });
});
