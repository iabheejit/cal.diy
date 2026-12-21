import type { PrismaClient } from "@calcom/prisma/client";
import { MembershipRole } from "@calcom/prisma/enums";

const teamSelect = {
  id: true,
  name: true,
  slug: true,
  bio: true,
  logoUrl: true,
  brandColor: true,
  darkBrandColor: true,
  theme: true,
  timeZone: true,
  weekStart: true,
  timeFormat: true,
  isPrivate: true,
  hideBookATeamMember: true,
  createdAt: true,
} as const;

export type TeamDto = {
  id: number;
  name: string;
  slug: string | null;
  bio: string | null;
  logoUrl: string | null;
  brandColor: string | null;
  darkBrandColor: string | null;
  theme: string | null;
  timeZone: string;
  weekStart: string;
  timeFormat: number | null;
  isPrivate: boolean;
  hideBookATeamMember: boolean;
  createdAt: Date;
};

export type TeamUpdateInput = Partial<
  Pick<
    TeamDto,
    | "name"
    | "slug"
    | "bio"
    | "logoUrl"
    | "brandColor"
    | "darkBrandColor"
    | "theme"
    | "timeZone"
    | "weekStart"
    | "timeFormat"
    | "isPrivate"
    | "hideBookATeamMember"
  >
>;

export class TeamRepository {
  constructor(private readonly prismaClient: PrismaClient) {}

  async findById({ id }: { id: number }): Promise<TeamDto | null> {
    return this.prismaClient.team.findFirst({
      where: { id, isOrganization: false, parentId: null },
      select: teamSelect,
    });
  }

  async findBySlug({ slug }: { slug: string }): Promise<TeamDto | null> {
    return this.prismaClient.team.findFirst({
      where: { slug, isOrganization: false, parentId: null },
      select: teamSelect,
    });
  }

  async isSlugTaken({ slug, excludeTeamId }: { slug: string; excludeTeamId?: number }): Promise<boolean> {
    const team = await this.prismaClient.team.findFirst({
      where: {
        slug,
        parentId: null,
        ...(excludeTeamId ? { id: { not: excludeTeamId } } : {}),
      },
      select: { id: true },
    });
    return !!team;
  }

  async findAllByUserIdIncludeMembership({ userId }: { userId: number }) {
    const memberships = await this.prismaClient.membership.findMany({
      where: { userId, team: { isOrganization: false, parentId: null } },
      select: {
        role: true,
        accepted: true,
        team: { select: teamSelect },
      },
      orderBy: { team: { name: "asc" } },
    });
    return memberships.map(({ role, accepted, team }) => ({ ...team, role, accepted }));
  }

  async createWithOwner({
    name,
    slug,
    bio,
    ownerId,
  }: {
    name: string;
    slug: string;
    bio?: string | null;
    ownerId: number;
  }): Promise<TeamDto> {
    return this.prismaClient.team.create({
      data: {
        name,
        slug,
        bio: bio ?? null,
        members: {
          create: { userId: ownerId, role: MembershipRole.OWNER, accepted: true },
        },
      },
      select: teamSelect,
    });
  }

  async update({ id, data }: { id: number; data: TeamUpdateInput }): Promise<TeamDto> {
    return this.prismaClient.team.update({
      where: { id },
      data,
      select: teamSelect,
    });
  }

  async delete({ id }: { id: number }): Promise<void> {
    // VerificationToken.team has no onDelete cascade, so pending invite tokens would block the delete.
    await this.prismaClient.$transaction([
      this.prismaClient.verificationToken.deleteMany({ where: { teamId: id } }),
      this.prismaClient.team.delete({ where: { id } }),
    ]);
  }
}
