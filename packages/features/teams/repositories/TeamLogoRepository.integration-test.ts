import { prisma } from "@calcom/prisma";
import { afterAll, describe, expect, it } from "vitest";
import { TeamLogoRepository } from "./TeamLogoRepository";

const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const OLD_DATA = "data:image/png;base64,OLD";
const NEW_DATA = "data:image/png;base64,NEW";

describe("TeamLogoRepository.replaceByTeamId (Postgres)", () => {
  const repository = new TeamLogoRepository(prisma);
  const teamIds: number[] = [];

  afterAll(async () => {
    await prisma.avatar.deleteMany({ where: { teamId: { in: teamIds } } });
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
    const oldLogoUrl = `/api/avatar/old-${runId}.png`;
    const team = await prisma.team.create({
      data: { name: `logo-fail-${runId}`, slug: `logo-fail-${runId}`, logoUrl: oldLogoUrl },
      select: { id: true },
    });
    teamIds.push(team.id);
    await prisma.avatar.create({
      data: { teamId: team.id, userId: 0, isBanner: false, data: OLD_DATA, objectKey: `old-${runId}` },
    });

    // A trigger scoped to this team makes only the UPDATE inside the transaction fail, after the avatar upsert has run.
    const failureName = `fail_team_logo_${team.id}`;
    await prisma.$executeRawUnsafe(
      `CREATE FUNCTION ${failureName}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced team update failure'; END $$`
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER ${failureName} BEFORE UPDATE ON "Team" FOR EACH ROW WHEN (OLD.id = ${team.id}) EXECUTE FUNCTION ${failureName}()`
    );

    try {
      await expect(repository.replaceByTeamId({ teamId: team.id, data: NEW_DATA })).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${failureName} ON "Team"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${failureName}()`);
    }

    const avatar = await prisma.avatar.findFirst({
      where: { teamId: team.id, userId: 0, isBanner: false },
      select: { objectKey: true, data: true },
    });
    const storedTeam = await prisma.team.findUnique({ where: { id: team.id }, select: { logoUrl: true } });
    expect(avatar).toEqual({ objectKey: `old-${runId}`, data: OLD_DATA });
    expect(storedTeam?.logoUrl).toBe(oldLogoUrl);
  });
});
