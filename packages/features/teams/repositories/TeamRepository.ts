import { ErrorWithCode } from "@calcom/lib/errors";
import { Prisma, type PrismaClient } from "@calcom/prisma/client";
import { MembershipRole, SchedulingType } from "@calcom/prisma/enums";

export const teamSelect = {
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

const publicTeamSelect = {
  id: true,
  slug: true,
  name: true,
  bio: true,
  logoUrl: true,
  isPrivate: true,
  hideBookATeamMember: true,
  theme: true,
  brandColor: true,
  darkBrandColor: true,
} as const;

export type PublicTeamDto = {
  id: number;
  slug: string | null;
  name: string;
  bio: string | null;
  logoUrl: string | null;
  isPrivate: boolean;
  hideBookATeamMember: boolean;
  theme: string | null;
  brandColor: string | null;
  darkBrandColor: string | null;
};

export type PublicTeamEventTypeDto = {
  id: number;
  slug: string;
  title: string;
  description: string | null;
  length: number;
  schedulingType: SchedulingType | null;
};

// Only map conflicts on a slug index: a future unique constraint on another column must not be reported as a taken URL.
// Postgres reports either the column list or the index name (e.g. Team_slug_root_key) as the target.
function isSlugConflict(error: Prisma.PrismaClientKnownRequestError): boolean {
  const target = error.meta?.target;
  const targets = Array.isArray(target) ? target : [target];
  return targets.some((entry) => typeof entry === "string" && entry.includes("slug"));
}

function mapSlugConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    isSlugConflict(error)
  ) {
    throw ErrorWithCode.Factory.BadRequest("slug_taken");
  }
  throw error;
}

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

  async findBySlug({ slug }: { slug: string }): Promise<PublicTeamDto | null> {
    return this.prismaClient.team.findFirst({
      where: { slug, parentId: null, isOrganization: false },
      select: publicTeamSelect,
    });
  }

  async findPublicEventTypesByTeamId({ teamId }: { teamId: number }): Promise<PublicTeamEventTypeDto[]> {
    return this.prismaClient.eventType.findMany({
      where: {
        teamId,
        hidden: false,
        OR: [{ schedulingType: null }, { schedulingType: { not: SchedulingType.MANAGED } }],
      },
      select: { id: true, slug: true, title: true, description: true, length: true, schedulingType: true },
      orderBy: [{ position: "desc" }, { id: "asc" }],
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
    try {
      return await this.prismaClient.team.create({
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
    } catch (error) {
      return mapSlugConflict(error);
    }
  }

  async update({ id, data }: { id: number; data: TeamUpdateInput }): Promise<TeamDto> {
    try {
      return await this.prismaClient.team.update({
        where: { id },
        data,
        select: teamSelect,
      });
    } catch (error) {
      return mapSlugConflict(error);
    }
  }

  async delete({ id }: { id: number }): Promise<void> {
    // The FK only nulls teamId on delete, which would leave live signup tokens for a team that no longer exists.
    await this.prismaClient.$transaction([
      this.prismaClient.verificationToken.deleteMany({ where: { teamId: id } }),
      this.prismaClient.team.delete({ where: { id } }),
    ]);
  }
}
