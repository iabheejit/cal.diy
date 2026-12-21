import type { ITeamPermissionServiceDeps } from "@calcom/features/teams/services/TeamPermissionService";
import { MembershipRole, SchedulingType } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHandler } from "./create.handler";

const { rolesByTeam, mockCreate } = vi.hoisted(() => ({
  rolesByTeam: new Map<number, MembershipRole>(),
  mockCreate: vi.fn(),
}));

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", async () => {
  const { TeamPermissionService } = await import("@calcom/features/teams/services/TeamPermissionService");
  // Only accepted memberships are present in this map, matching the repository contract.
  const membershipRepository: ITeamPermissionServiceDeps["membershipRepository"] = {
    findAcceptedRoleByUserIdAndTeamId: async ({ teamId }) => rolesByTeam.get(teamId) ?? null,
    findAcceptedTeamRolesByUserId: async () =>
      [...rolesByTeam.entries()].map(([teamId, role]) => ({ teamId, role })),
  };
  return {
    getTeamPermissionService: () => new TeamPermissionService({ membershipRepository }),
  };
});

vi.mock("@calcom/features/eventtypes/repositories/eventTypeRepository", () => ({
  EventTypeRepository: vi.fn().mockImplementation(function () {
    return { create: mockCreate };
  }),
}));

vi.mock("@calcom/app-store/_utils/getDefaultLocations", () => ({
  getDefaultLocations: vi.fn().mockResolvedValue([]),
}));

const TEAM_ID = 10;

type HandlerArgs = Parameters<typeof createHandler>[0];

const makeCtx = (overrides: { role?: "USER" | "ADMIN"; organizationId?: number | null } = {}) =>
  ({
    user: {
      id: 1,
      role: overrides.role ?? "USER",
      organizationId: overrides.organizationId ?? null,
      organization: { isOrgAdmin: false },
      profile: { id: 1 },
      metadata: {},
      email: "user@example.com",
    },
    prisma: { organizationSettings: { findUnique: vi.fn().mockResolvedValue(null) } },
  }) as unknown as HandlerArgs["ctx"];

const makeInput = (overrides: Record<string, unknown> = {}) =>
  ({
    title: "Standup",
    slug: "standup",
    length: 30,
    ...overrides,
  }) as unknown as HandlerArgs["input"];

describe("createHandler team permissions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rolesByTeam.clear();
    mockCreate.mockResolvedValue({ id: 99 });
  });

  it("rejects a team MEMBER", async () => {
    rolesByTeam.set(TEAM_ID, MembershipRole.MEMBER);

    await expect(
      createHandler({
        ctx: makeCtx(),
        input: makeInput({ teamId: TEAM_ID, schedulingType: SchedulingType.ROUND_ROBIN }),
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("rejects a non-member (including a pending invite)", async () => {
    await expect(
      createHandler({
        ctx: makeCtx(),
        input: makeInput({ teamId: TEAM_ID, schedulingType: SchedulingType.COLLECTIVE }),
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("does not let an org-level role stand in for team membership", async () => {
    rolesByTeam.set(500, MembershipRole.OWNER);

    await expect(
      createHandler({
        ctx: makeCtx({ organizationId: 500 }),
        input: makeInput({ teamId: TEAM_ID, schedulingType: SchedulingType.ROUND_ROBIN }),
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it.each([
    MembershipRole.ADMIN,
    MembershipRole.OWNER,
  ])("lets a team %s create a round robin event", async (role) => {
    rolesByTeam.set(TEAM_ID, role);

    const result = await createHandler({
      ctx: makeCtx(),
      input: makeInput({ teamId: TEAM_ID, schedulingType: SchedulingType.ROUND_ROBIN }),
    });

    expect(result).toEqual({ eventType: { id: 99 } });
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        schedulingType: SchedulingType.ROUND_ROBIN,
        team: { connect: { id: TEAM_ID } },
        users: undefined,
      })
    );
  });

  it("lets a team ADMIN create a collective event", async () => {
    rolesByTeam.set(TEAM_ID, MembershipRole.ADMIN);

    await createHandler({
      ctx: makeCtx(),
      input: makeInput({ teamId: TEAM_ID, schedulingType: SchedulingType.COLLECTIVE }),
    });

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ schedulingType: SchedulingType.COLLECTIVE })
    );
  });

  it("rejects a team event without a scheduling type", async () => {
    rolesByTeam.set(TEAM_ID, MembershipRole.ADMIN);

    await expect(
      createHandler({ ctx: makeCtx(), input: makeInput({ teamId: TEAM_ID }) })
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: "team_event_type_requires_rr_or_collective" });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("rejects a MANAGED team event", async () => {
    rolesByTeam.set(TEAM_ID, MembershipRole.OWNER);

    await expect(
      createHandler({
        ctx: makeCtx(),
        input: makeInput({ teamId: TEAM_ID, schedulingType: SchedulingType.MANAGED }),
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: "team_event_type_requires_rr_or_collective" });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("keeps the system admin bypass but still validates the scheduling type", async () => {
    await expect(
      createHandler({
        ctx: makeCtx({ role: "ADMIN" }),
        input: makeInput({ teamId: TEAM_ID, schedulingType: SchedulingType.ROUND_ROBIN }),
      })
    ).resolves.toEqual({ eventType: { id: 99 } });

    await expect(
      createHandler({ ctx: makeCtx({ role: "ADMIN" }), input: makeInput({ teamId: TEAM_ID }) })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("creates personal event types without any team permission", async () => {
    const result = await createHandler({ ctx: makeCtx(), input: makeInput() });

    expect(result).toEqual({ eventType: { id: 99 } });
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ owner: { connect: { id: 1 } }, users: { connect: { id: 1 } } })
    );
  });
});
