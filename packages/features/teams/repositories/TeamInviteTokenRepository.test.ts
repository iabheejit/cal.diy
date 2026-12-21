import type { PrismaClient } from "@calcom/prisma/client";
import { describe, expect, it, vi } from "vitest";
import { TeamInviteTokenRepository } from "./TeamInviteTokenRepository";

describe("TeamInviteTokenRepository.findAllByTeamId", () => {
  it("only asks for tokens that have not expired", async () => {
    const findMany = vi.fn(async () => []);
    const repository = new TeamInviteTokenRepository({
      verificationToken: { findMany },
    } as unknown as PrismaClient);

    const before = Date.now();
    await repository.findAllByTeamId({ teamId: 7 });

    const [args] = findMany.mock.calls[0] as unknown as [
      { where: { teamId: number; expires: { gt: Date } } },
    ];
    expect(args.where.teamId).toBe(7);
    expect(args.where.expires.gt.getTime()).toBeGreaterThanOrEqual(before);
  });
});
