import type { ITeamPermissionServiceDeps } from "@calcom/features/teams/services/TeamPermissionService";
import { MembershipRole, SchedulingType } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getActiveOnOptions } from "../getActiveOnOptions.handler";

vi.mock("@calcom/lib/checkRateLimitAndThrowError", () => ({
  checkRateLimitAndThrowError: vi.fn(),
}));

const { rolesByTeam, mockFindMemberships, mockFindProfile } = vi.hoisted(() => ({
  rolesByTeam: new Map<number, MembershipRole>(),
  mockFindMemberships: vi.fn(),
  mockFindProfile: vi.fn(),
}));

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", async () => {
  const { TeamPermissionService } = await import("@calcom/features/teams/services/TeamPermissionService");
  const membershipRepository: ITeamPermissionServiceDeps["membershipRepository"] = {
    findAcceptedRoleByUserIdAndTeamId: async ({ teamId }) => rolesByTeam.get(teamId) ?? null,
    findAcceptedTeamRolesByUserId: async () =>
      [...rolesByTeam.entries()].map(([teamId, role]) => ({ teamId, role })),
  };
  return { getTeamPermissionService: () => new TeamPermissionService({ membershipRepository }) };
});

vi.mock("@calcom/features/membership/repositories/MembershipRepository", () => ({
  MembershipRepository: { findAllByUpIdIncludeMinimalEventTypes: mockFindMemberships },
}));

vi.mock("@calcom/features/profile/repositories/ProfileRepository", () => ({
  ProfileRepository: { findByUpIdWithAuth: mockFindProfile },
}));

vi.mock("@calcom/features/eventtypes/repositories/eventTypeRepository", () => ({
  EventTypeRepository: vi.fn().mockImplementation(function () {
    return { findAllByUpIdWithMinimalData: vi.fn().mockResolvedValue([]) };
  }),
}));

type HandlerArgs = Parameters<typeof getActiveOnOptions>[0];

const makeMembership = (teamId: number, role: MembershipRole) => ({
  role,
  team: {
    id: teamId,
    name: `Team ${teamId}`,
    parentId: null,
    isOrganization: false,
    metadata: {},
    eventTypes: [
      {
        id: teamId * 10,
        title: `Managed ${teamId}`,
        userId: null,
        schedulingType: SchedulingType.MANAGED,
        metadata: null,
      },
    ],
  },
});

describe("getActiveOnOptions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rolesByTeam.clear();
    mockFindProfile.mockResolvedValue({ username: "u", name: "U", organization: null });
  });

  const run = (teamId?: number) =>
    getActiveOnOptions({
      ctx: { user: { id: 1, profile: { upId: "usr-1" } }, prisma: {} },
      input: { teamId, isOrg: false },
    } as unknown as HandlerArgs);

  it("lists managed event types only for teams where the user is ADMIN or OWNER", async () => {
    rolesByTeam.set(100, MembershipRole.MEMBER);
    rolesByTeam.set(200, MembershipRole.ADMIN);
    mockFindMemberships.mockResolvedValue([
      makeMembership(100, MembershipRole.MEMBER),
      makeMembership(200, MembershipRole.ADMIN),
    ]);

    const memberView = await run(100);
    const adminView = await run(200);

    expect(memberView.eventTypeOptions).toEqual([]);
    expect(adminView.eventTypeOptions).toEqual([{ value: "2000", label: "Managed 200" }]);
  });
});
