import type { PrismaClient } from "@calcom/prisma/client";
import { v4 as uuidv4 } from "uuid";

// Team logos share the Avatar table with user avatars; a row with no user is team-owned.
const TEAM_OWNED_AVATAR_USER_ID = 0;

export class TeamLogoRepository {
  constructor(private readonly prismaClient: PrismaClient) {}

  async upsertByTeamId({ teamId, data }: { teamId: number; data: string }): Promise<{ objectKey: string }> {
    const objectKey = uuidv4();
    const where = {
      teamId_userId_isBanner: { teamId, userId: TEAM_OWNED_AVATAR_USER_ID, isBanner: false },
    };
    return this.prismaClient.avatar.upsert({
      where,
      create: { teamId, data, objectKey, isBanner: false },
      update: { data, objectKey },
      select: { objectKey: true },
    });
  }

  async deleteByTeamId({ teamId }: { teamId: number }): Promise<void> {
    await this.prismaClient.avatar.deleteMany({
      where: { teamId, userId: TEAM_OWNED_AVATAR_USER_ID, isBanner: false },
    });
  }
}
