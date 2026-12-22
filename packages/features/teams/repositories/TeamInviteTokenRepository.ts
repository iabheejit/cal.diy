import type { PrismaClient } from "@calcom/prisma/client";

const tokenSelect = {
  id: true,
  identifier: true,
  token: true,
  expires: true,
  teamId: true,
} as const;

export type TeamInviteTokenDto = {
  id: number;
  identifier: string;
  token: string;
  expires: Date;
  teamId: number | null;
};

export class TeamInviteTokenRepository {
  constructor(private readonly prismaClient: PrismaClient) {}

  async create({
    identifier,
    token,
    expires,
    teamId,
    expiresInDays,
  }: {
    identifier: string;
    token: string;
    expires: Date;
    teamId: number;
    expiresInDays: number;
  }): Promise<TeamInviteTokenDto> {
    return this.prismaClient.verificationToken.create({
      data: { identifier, token, expires, teamId, expiresInDays },
      select: tokenSelect,
    });
  }

  // Expired tokens are hidden on purpose: they can no longer be redeemed, so listing them as pending
  // signups would mislead admins. Deleting them is deferred to M3.
  async findAllByTeamId({ teamId }: { teamId: number }): Promise<TeamInviteTokenDto[]> {
    return this.prismaClient.verificationToken.findMany({
      where: { teamId, expires: { gt: new Date() } },
      select: tokenSelect,
      orderBy: { createdAt: "desc" },
    });
  }

  async deleteById({ id }: { id: number }) {
    await this.prismaClient.verificationToken.deleteMany({ where: { id } });
  }

  // Only older rows, so that two overlapping invites can't delete each other's link.
  async deleteByIdentifierAndTeamIdOlderThanId({
    identifier,
    teamId,
    id,
  }: {
    identifier: string;
    teamId: number;
    id: number;
  }) {
    await this.prismaClient.verificationToken.deleteMany({ where: { identifier, teamId, id: { lt: id } } });
  }

  async deleteByIdentifierAndTeamId({ identifier, teamId }: { identifier: string; teamId: number }) {
    await this.prismaClient.verificationToken.deleteMany({ where: { identifier, teamId } });
  }
}
