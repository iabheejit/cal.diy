import type { PrismaClient } from "@calcom/prisma/client";
import { describe, expect, it, vi } from "vitest";
import { TeamLogoRepository } from "./TeamLogoRepository";

function setup() {
  const avatar = { upsert: vi.fn(), deleteMany: vi.fn() };
  const team = { update: vi.fn() };
  const tx = { avatar, team };
  const transaction = vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx));
  return {
    avatar,
    team,
    transaction,
    repository: new TeamLogoRepository({ avatar, $transaction: transaction } as unknown as PrismaClient),
  };
}

describe("TeamLogoRepository", () => {
  it("upserts the team row (userId 0, not a banner) and points logoUrl at the same key in one transaction", async () => {
    const { avatar, team, transaction, repository } = setup();
    avatar.upsert.mockResolvedValue({ objectKey: "ignored" });
    team.update.mockImplementation(async ({ data }: { data: { logoUrl: string } }) => ({ ...data }));
    const result = await repository.replaceByTeamId({ teamId: 7, data: "data:image/png;base64,AAAA" });
    const args = avatar.upsert.mock.calls[0][0];
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(args.where).toEqual({ teamId_userId_isBanner: { teamId: 7, userId: 0, isBanner: false } });
    expect(team.update.mock.calls[0][0].where).toEqual({ id: 7 });
    expect(team.update.mock.calls[0][0].data.logoUrl).toBe(`/api/avatar/${args.update.objectKey}.png`);
    expect(args.create.objectKey).toBe(args.update.objectKey);
    expect(result.logoUrl).toBe(`/api/avatar/${args.update.objectKey}.png`);
  });

  it("deletes only the team's own logo row", async () => {
    const { avatar, repository } = setup();
    await repository.deleteByTeamId({ teamId: 7 });
    expect(avatar.deleteMany).toHaveBeenCalledWith({ where: { teamId: 7, userId: 0, isBanner: false } });
  });
});
