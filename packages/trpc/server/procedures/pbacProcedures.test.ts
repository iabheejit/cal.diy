import { MembershipRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCheckPermission } = vi.hoisted(() => ({ mockCheckPermission: vi.fn() }));

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({
  getTeamPermissionService: () => ({ checkPermission: mockCheckPermission }),
}));

vi.mock("./authedProcedure", async () => {
  const { initTRPC } = await import("@trpc/server");
  const t = initTRPC.context<{ user: { id: number } }>().create();
  return { default: t.procedure, t };
});

import { createOrgPbacProcedure, createTeamPbacProcedure } from "./pbacProcedures";

async function buildCaller(procedureFactory: () => unknown) {
  const { t } = (await import("./authedProcedure")) as unknown as {
    t: ReturnType<typeof import("@trpc/server").initTRPC.create>;
  };
  const procedure = procedureFactory() as { query: (fn: () => string) => unknown };
  const router = t.router({ probe: procedure.query(() => "ok") as never });
  return router.createCaller({ user: { id: 7 } } as never) as unknown as {
    probe: (input?: { teamId: number }) => Promise<string>;
  };
}

describe("createTeamPbacProcedure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects a user who is not an accepted team member", async () => {
    mockCheckPermission.mockResolvedValue(false);
    const caller = await buildCaller(() =>
      createTeamPbacProcedure("booking.readTeamBookings", [MembershipRole.ADMIN])
    );

    await expect(caller.probe({ teamId: 3 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mockCheckPermission).toHaveBeenCalledWith({
      userId: 7,
      teamId: 3,
      permission: "booking.readTeamBookings",
      fallbackRoles: [MembershipRole.ADMIN],
    });
  });

  it("allows a member whose role is in fallbackRoles", async () => {
    mockCheckPermission.mockResolvedValue(true);
    const caller = await buildCaller(() =>
      createTeamPbacProcedure("booking.readTeamBookings", [MembershipRole.MEMBER])
    );

    await expect(caller.probe({ teamId: 3 })).resolves.toBe("ok");
  });
});

describe("createOrgPbacProcedure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("always rejects because organizations are unsupported", async () => {
    const caller = await buildCaller(() => createOrgPbacProcedure("organization.read"));

    await expect(caller.probe()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mockCheckPermission).not.toHaveBeenCalled();
  });
});
