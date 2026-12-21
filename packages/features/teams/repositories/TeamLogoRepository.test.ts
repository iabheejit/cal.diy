import type { PrismaClient } from "@calcom/prisma/client";
import { describe, expect, it, vi } from "vitest";
import { TeamLogoRepository } from "./TeamLogoRepository";

function setup() {
  const avatar = { upsert: vi.fn(), deleteMany: vi.fn() };
  return { avatar, repository: new TeamLogoRepository({ avatar } as unknown as PrismaClient) };
}

describe("TeamLogoRepository", () => {
  it("upserts the team row (userId 0, not a banner) with a fresh object key", async () => {
    const { avatar, repository } = setup();
    avatar.upsert.mockImplementation(async ({ create }: { create: { objectKey: string } }) => ({
      objectKey: create.objectKey,
    }));
    const result = await repository.upsertByTeamId({ teamId: 7, data: "data:image/png;base64,AAAA" });
    const args = avatar.upsert.mock.calls[0][0];
    expect(args.where).toEqual({ teamId_userId_isBanner: { teamId: 7, userId: 0, isBanner: false } });
    expect(args.update.objectKey).toBe(result.objectKey);
    expect(args.select).toEqual({ objectKey: true });
  });

  it("deletes only the team's own logo row", async () => {
    const { avatar, repository } = setup();
    await repository.deleteByTeamId({ teamId: 7 });
    expect(avatar.deleteMany).toHaveBeenCalledWith({ where: { teamId: 7, userId: 0, isBanner: false } });
  });
});
