import { prisma } from "@calcom/prisma";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TeamLogoRepository } from "./TeamLogoRepository";

const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const OLD_DATA = "data:image/png;base64,OLD";
const NEW_DATA = "data:image/png;base64,NEW";

describe("TeamLogoRepository.replaceByTeamId (Postgres)", () => {
  const repository = new TeamLogoRepository(prisma);
  const teamIds: number[] = [];
  // The Avatar table has no foreign key to Team, so an avatar can exist for a team id that has no team row.
  const missingTeamId = 2_000_000_000 + Math.floor(Math.random() * 1_000_000);

  beforeAll(async () => {
    await prisma.avatar.deleteMany({ where: { teamId: missingTeamId } });
  });

  afterAll(async () => {
    await prisma.avatar.deleteMany({ where: { teamId: { in: [...teamIds, missingTeamId] } } });
    await prisma.team.deleteMany({ where: { id: { in: teamIds } } });
  });

  it("stores the image and sets logoUrl to its key", async () => {
    const team = await prisma.team.create({
      data: { name: `logo-${runId}`, slug: `logo-${runId}` },
      select: { id: true },
    });
    teamIds.push(team.id);

    const result = await repository.replaceByTeamId({ teamId: team.id, data: NEW_DATA });

    const avatar = await prisma.avatar.findFirst({
      where: { teamId: team.id, userId: 0, isBanner: false },
      select: { objectKey: true, data: true },
    });
    expect(avatar?.data).toBe(NEW_DATA);
    expect(result.logoUrl).toBe(`/api/avatar/${avatar?.objectKey}.png`);
  });

  it("keeps the previous avatar row and logoUrl when the team update fails", async () => {
    await prisma.avatar.create({
      data: { teamId: missingTeamId, userId: 0, isBanner: false, data: OLD_DATA, objectKey: `old-${runId}` },
    });

    await expect(repository.replaceByTeamId({ teamId: missingTeamId, data: NEW_DATA })).rejects.toThrow();

    const avatar = await prisma.avatar.findFirst({
      where: { teamId: missingTeamId, userId: 0, isBanner: false },
      select: { objectKey: true, data: true },
    });
    expect(avatar).toEqual({ objectKey: `old-${runId}`, data: OLD_DATA });
  });
});
