import type { PrismaClient } from "@calcom/prisma/client";
import { v4 as uuidv4 } from "uuid";

// Team logos share the Avatar table with user avatars; userId 0 marks a team-owned row.
export class TeamLogoRepository {
  constructor(private readonly prismaClient: PrismaClient) {}

  async upsertByTeamId({ teamId, data }: { teamId: number; data: string }): Promise<{ objectKey: string }> {
    const objectKey = uuidv4();
    const where = { teamId_userId_isBanner: { teamId, userId: 0, isBanner: false } };
    return this.prismaClient.avatar.upsert({
      where,
      create: { teamId, data, objectKey, isBanner: false },
      update: { data, objectKey },
      select: { objectKey: true },
    });
  }

  async deleteByTeamId({ teamId }: { teamId: number }): Promise<void> {
    await this.prismaClient.avatar.deleteMany({ where: { teamId, userId: 0, isBanner: false } });
  }
}
