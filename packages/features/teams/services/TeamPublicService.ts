import type { MembershipRepository } from "@calcom/features/membership/repositories/MembershipRepository";
import type { TeamPublicProfileDto } from "@calcom/lib/dto/TeamPublicProfileDto";
import { TeamPublicProfileDtoSchema } from "@calcom/lib/dto/TeamPublicProfileDto";
import { isReservedTeamSlug } from "@calcom/lib/reservedSlugs";
import type { TeamRepository } from "../repositories/TeamRepository";

export interface ITeamPublicServiceDeps {
  teamRepository: Pick<TeamRepository, "findBySlug" | "findPublicEventTypesByTeamId">;
  membershipRepository: Pick<MembershipRepository, "findByTeamIdIncludeUser">;
}

export class TeamPublicService {
  constructor(private readonly deps: ITeamPublicServiceDeps) {}

  async getPublicProfile({ slug }: { slug: string }): Promise<TeamPublicProfileDto | null> {
    const normalizedSlug = slug.toLowerCase();
    // The reserved check runs before any query so a reserved path never touches the database.
    if (isReservedTeamSlug(normalizedSlug)) return null;

    const team = await this.deps.teamRepository.findBySlug({ slug: normalizedSlug });
    if (!team || !team.slug) return null;

    const membersVisible = !team.isPrivate && !team.hideBookATeamMember;
    const [eventTypes, memberships] = await Promise.all([
      this.deps.teamRepository.findPublicEventTypesByTeamId({ teamId: team.id }),
      membersVisible ? this.deps.membershipRepository.findByTeamIdIncludeUser({ teamId: team.id }) : [],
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
      // Pending invitees are not members yet, and email is deliberately not part of the DTO.
      members: memberships
        .filter((membership) => membership.accepted)
        .map(({ user }) => ({ name: user.name, username: user.username, avatarUrl: user.avatarUrl })),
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
}
