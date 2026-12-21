import type { PrismaClient } from "@calcom/prisma/client";
import { describe, expect, it, vi } from "vitest";
import { MembershipRepository } from "./MembershipRepository";

describe("MembershipRepository.findByTeamIdIncludeUser", () => {
  it("selects only public user fields and orders accepted members, then role, then name and email", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repository = new MembershipRepository({ membership: { findMany } } as unknown as PrismaClient);

    await repository.findByTeamIdIncludeUser({ teamId: 7 });

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith({
      where: { teamId: 7 },
      select: {
        role: true,
        accepted: true,
        user: {
          select: { id: true, name: true, username: true, email: true, avatarUrl: true },
        },
      },
      orderBy: [
        { accepted: "desc" },
        { role: "desc" },
        { user: { name: "asc" } },
        { user: { email: "asc" } },
      ],
    });
  });
});

describe("MembershipRepository.findAcceptedByTeamIdIncludePublicUser", () => {
  it("only reads accepted memberships and never selects email", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repository = new MembershipRepository({ membership: { findMany } } as unknown as PrismaClient);

    await repository.findAcceptedByTeamIdIncludePublicUser({ teamId: 7 });

    expect(findMany).toHaveBeenCalledWith({
      where: { teamId: 7, accepted: true },
      select: { user: { select: { name: true, username: true, avatarUrl: true } } },
      orderBy: [{ role: "desc" }, { user: { name: "asc" } }, { user: { username: "asc" } }],
    });
  });
});
