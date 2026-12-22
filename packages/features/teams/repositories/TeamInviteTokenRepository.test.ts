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

describe("TeamInviteTokenRepository token deletes", () => {
  const setup = () => {
    const deleteMany = vi.fn(async () => ({ count: 1 }));
    const repository = new TeamInviteTokenRepository({
      verificationToken: { deleteMany },
    } as unknown as PrismaClient);
    return { deleteMany, repository };
  };

  it("deletes a single row by its id", async () => {
    const { deleteMany, repository } = setup();
    await repository.deleteById({ id: 3 });
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: 3 } });
  });

  it("deletes only rows older than the given one for that email and team", async () => {
    const { deleteMany, repository } = setup();
    await repository.deleteByIdentifierAndTeamIdOlderThanId({ identifier: "a@b.co", teamId: 7, id: 3 });
    expect(deleteMany).toHaveBeenCalledWith({
      where: { identifier: "a@b.co", teamId: 7, id: { lt: 3 } },
    });
  });
});
