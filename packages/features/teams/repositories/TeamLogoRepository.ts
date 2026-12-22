import type { PrismaClient } from "@calcom/prisma/client";
import { v4 as uuidv4 } from "uuid";
import { type TeamDto, teamSelect } from "./TeamRepository";

// Team logos share the Avatar table with user avatars; a row with no user is team-owned.
const TEAM_OWNED_AVATAR_USER_ID = 0;

export class TeamLogoRepository {
  constructor(private readonly prismaClient: PrismaClient) {}

  // One transaction so a failed team update cannot leave a new image behind a logoUrl that still points at the old key.
  async replaceByTeamId({ teamId, data }: { teamId: number; data: string }): Promise<TeamDto> {
    const objectKey = uuidv4();
    return this.prismaClient.$transaction(async (tx) => {
      await tx.avatar.upsert({
        where: {
          teamId_userId_isBanner: { teamId, userId: TEAM_OWNED_AVATAR_USER_ID, isBanner: false },
        },
        create: { teamId, data, objectKey, isBanner: false },
        update: { data, objectKey },
        select: { objectKey: true },
      });
      return tx.team.update({
        where: { id: teamId },
        data: { logoUrl: `/api/avatar/${objectKey}.png` },
        select: teamSelect,
      });
    });
  }

  async deleteByTeamId({ teamId }: { teamId: number }): Promise<void> {
    await this.prismaClient.avatar.deleteMany({
      where: { teamId, userId: TEAM_OWNED_AVATAR_USER_ID, isBanner: false },
    });
  }
}
