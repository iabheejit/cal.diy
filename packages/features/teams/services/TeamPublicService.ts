import type { MembershipRepository } from "@calcom/features/membership/repositories/MembershipRepository";
import type { TeamPublicProfileDto } from "@calcom/lib/dto/TeamPublicProfileDto";
import { TeamPublicProfileDtoSchema } from "@calcom/lib/dto/TeamPublicProfileDto";
import { isReservedTeamSlug } from "@calcom/lib/reservedSlugs";
import type { PublicTeamDto, TeamRepository } from "../repositories/TeamRepository";

export interface ITeamPublicServiceDeps {
  teamRepository: Pick<TeamRepository, "findBySlug" | "findPublicEventTypesByTeamId">;
  membershipRepository: Pick<MembershipRepository, "findAcceptedByTeamIdIncludePublicUser">;
}

export type TeamPublicSummary = Pick<
  PublicTeamDto,
  "id" | "slug" | "name" | "logoUrl" | "isPrivate" | "theme" | "brandColor" | "darkBrandColor"
> & { slug: string };

export class TeamPublicService {
  constructor(private readonly deps: ITeamPublicServiceDeps) {}

  async getPublicSummary({ slug }: { slug: string }): Promise<TeamPublicSummary | null> {
    const team = await this.findPublicTeamBySlug(slug);
    if (!team) return null;

    return {
      id: team.id,
      slug: team.slug,
      name: team.name,
      logoUrl: team.logoUrl,
      isPrivate: team.isPrivate,
      theme: team.theme,
      brandColor: team.brandColor,
      darkBrandColor: team.darkBrandColor,
    };
  }

  async getPublicProfile({ slug }: { slug: string }): Promise<TeamPublicProfileDto | null> {
    const team = await this.findPublicTeamBySlug(slug);
    if (!team) return null;

    const membersVisible = !team.isPrivate && !team.hideBookATeamMember;
    const [eventTypes, memberships] = await Promise.all([
      this.deps.teamRepository.findPublicEventTypesByTeamId({ teamId: team.id }),
      membersVisible
        ? this.deps.membershipRepository.findAcceptedByTeamIdIncludePublicUser({ teamId: team.id })
        : [],
    ]);

    return TeamPublicProfileDtoSchema.parse({
      id: team.id,
      slug: team.slug,
      name: team.name,
      bio: team.bio,
      logoUrl: team.logoUrl,
      theme: team.theme,
      brandColor: team.brandColor,
      darkBrandColor: team.darkBrandColor,
      isPrivate: team.isPrivate,
      membersVisible,
      members: memberships.map(({ user }) => ({
        name: user.name,
        username: user.username,
        avatarUrl: user.avatarUrl,
      })),
      eventTypes: eventTypes.map(({ id, slug: eventSlug, title, description, length, schedulingType }) => ({
        id,
        slug: eventSlug,
        title,
        description,
        length,
        schedulingType,
      })),
    });
  }

  // Reserved paths return before any query so they never touch the database.
  private async findPublicTeamBySlug(slug: string): Promise<(PublicTeamDto & { slug: string }) | null> {
    const normalizedSlug = slug.toLowerCase();
    if (isReservedTeamSlug(normalizedSlug)) return null;

    const team = await this.deps.teamRepository.findBySlug({ slug: normalizedSlug });
    if (!team || !team.slug) return null;
    return { ...team, slug: team.slug };
  }
}
