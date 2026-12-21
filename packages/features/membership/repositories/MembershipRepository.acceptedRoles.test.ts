import type { PrismaClient } from "@calcom/prisma/client";
import { describe, expect, it, vi } from "vitest";
import { MembershipRepository } from "./MembershipRepository";

describe("MembershipRepository accepted role lookups", () => {
  it("findAcceptedRoleByUserIdAndTeamId only matches accepted memberships and selects the role", async () => {
    const findFirst = vi.fn().mockResolvedValue({ role: "ADMIN" });
    const repository = new MembershipRepository({ membership: { findFirst } } as unknown as PrismaClient);

    expect(await repository.findAcceptedRoleByUserIdAndTeamId({ userId: 1, teamId: 2 })).toBe("ADMIN");
    expect(findFirst).toHaveBeenCalledWith({
      where: { userId: 1, teamId: 2, accepted: true },
      select: { role: true },
    });
  });

  it("findAcceptedRoleByUserIdAndTeamId returns null without an accepted membership", async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const repository = new MembershipRepository({ membership: { findFirst } } as unknown as PrismaClient);

    expect(await repository.findAcceptedRoleByUserIdAndTeamId({ userId: 1, teamId: 2 })).toBeNull();
  });

  it("findAcceptedTeamRolesByUserId only matches accepted memberships and selects teamId and role", async () => {
    const findMany = vi.fn().mockResolvedValue([{ teamId: 2, role: "MEMBER" }]);
    const repository = new MembershipRepository({ membership: { findMany } } as unknown as PrismaClient);

    expect(await repository.findAcceptedTeamRolesByUserId({ userId: 1 })).toEqual([
      { teamId: 2, role: "MEMBER" },
    ]);
    expect(findMany).toHaveBeenCalledWith({
      where: { userId: 1, accepted: true },
      select: { teamId: true, role: true },
    });
  });
});
