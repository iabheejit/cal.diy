import { randomBytes } from "node:crypto";
import type { TeamEventHostSyncService } from "@calcom/features/host/services/TeamEventHostSyncService";
import type { MembershipRepository } from "@calcom/features/membership/repositories/MembershipRepository";
import type { UserRepository } from "@calcom/features/users/repositories/UserRepository";
import { WEBAPP_URL } from "@calcom/lib/constants";
import { ErrorWithCode } from "@calcom/lib/errors";
import logger from "@calcom/lib/logger";
import { isReservedTeamSlugOnWrite } from "@calcom/lib/reservedSlugs";
import slugify from "@calcom/lib/slugify";
import { MembershipRole } from "@calcom/prisma/enums";
import type { ITeamInviteNotifier, TeamInviteNotification } from "../lib/TeamInviteNotifier";
import { normalizeTeamLogo } from "../lib/teamLogo";
import { canAssignRole, canManageMember, hasAtLeastRole } from "../lib/teamRoles";
import type { TeamInviteTokenRepository } from "../repositories/TeamInviteTokenRepository";
import type { TeamLogoRepository } from "../repositories/TeamLogoRepository";
import type { TeamDto, TeamRepository, TeamUpdateInput } from "../repositories/TeamRepository";

type Actor = { teamId: number; userId: number };

const log = logger.getSubLogger({ prefix: ["[TeamService]"] });

export const TEAM_INVITE_EXPIRY_DAYS = 7;

export interface ITeamServiceDeps {
  teamRepository: TeamRepository;
  teamLogoRepository: Pick<TeamLogoRepository, "replaceByTeamId" | "deleteByTeamId">;
  membershipRepository: MembershipRepository;
  userRepository: Pick<UserRepository, "findByEmail">;
  inviteTokenRepository: TeamInviteTokenRepository;
  inviteNotifier: ITeamInviteNotifier;
  hostSyncService: Pick<TeamEventHostSyncService, "addAcceptedMemberToAssignAllEventTypes">;
}

export class TeamService {
  constructor(private readonly deps: ITeamServiceDeps) {}

  async listForUser({ userId }: { userId: number }) {
    const rows = await this.deps.teamRepository.findAllByUserIdIncludeMembership({ userId });
    return {
      teams: rows.filter((row) => row.accepted),
      // A team the user hasn't joined shouldn't leak its settings, only what the invite banner needs.
      pendingInvites: rows
        .filter((row) => !row.accepted)
        .map(({ id, name, slug, logoUrl, role }) => ({ id, name, slug, logoUrl, role })),
    };
  }

  async getViewerRole({ teamId, userId }: Actor) {
    const { role } = await this.requireRole({ teamId, userId }, MembershipRole.MEMBER);
    return role;
  }

  async getForMember({ teamId, userId }: Actor) {
    const { role, team } = await this.requireRole({ teamId, userId }, MembershipRole.MEMBER);

    const memberships = await this.deps.membershipRepository.findByTeamIdIncludeUser({ teamId });
    const members = memberships.map(({ role: memberRole, accepted, user }) => ({
      id: user.id,
      name: user.name,
      username: user.username,
      email: user.email,
      avatarUrl: user.avatarUrl,
      role: memberRole,
      accepted,
    }));

    // Emails of people who haven't signed up yet are only visible to those who can manage invites.
    const signupTokens = hasAtLeastRole(role, MembershipRole.ADMIN)
      ? await this.deps.inviteTokenRepository.findAllByTeamId({ teamId })
      : [];
    // A re-invite holds two tokens while its email is being sent. The list is newest first.
    const newestByEmail = new Map<string, Date>();
    for (const { identifier, expires } of signupTokens) {
      if (!newestByEmail.has(identifier)) newestByEmail.set(identifier, expires);
    }
    const pendingSignups = Array.from(newestByEmail, ([email, expires]) => ({ email, expires }));

    return { team, role, members, pendingSignups };
  }

  async create({ userId, name, slug, bio }: { userId: number; name: string; slug?: string; bio?: string }) {
    const trimmedName = name.trim();
    if (!trimmedName) throw ErrorWithCode.Factory.BadRequest("Team name is required");

    const teamSlug = await this.resolveAvailableSlug(slug ?? trimmedName);
    return this.deps.teamRepository.createWithOwner({
      name: trimmedName,
      slug: teamSlug,
      bio,
      ownerId: userId,
    });
  }

  async update({ teamId, userId, data }: Actor & { data: TeamUpdateInput }) {
    const { team } = await this.requireRole({ teamId, userId }, MembershipRole.ADMIN);

    const update: TeamUpdateInput = { ...data };
    if (data.name !== undefined) {
      update.name = data.name.trim();
      if (!update.name) throw ErrorWithCode.Factory.BadRequest("Team name is required");
    }
    if (data.slug !== undefined && data.slug !== null) {
      // A team created before a word was reserved keeps working: only a changed URL is checked.
      update.slug =
        slugify(data.slug) === team.slug ? team.slug : await this.resolveAvailableSlug(data.slug, teamId);
    }

    return this.deps.teamRepository.update({ id: teamId, data: update });
  }

  async uploadLogo({ teamId, userId, logo }: Actor & { logo: string }) {
    await this.requireRole({ teamId, userId }, MembershipRole.ADMIN);
    const data = await normalizeTeamLogo(logo);
    return this.deps.teamLogoRepository.replaceByTeamId({ teamId, data });
  }

  async removeLogo({ teamId, userId }: Actor) {
    await this.requireRole({ teamId, userId }, MembershipRole.ADMIN);
    // The row is deleted first so the old /api/avatar URL stops resolving even if clearing logoUrl fails.
    await this.deps.teamLogoRepository.deleteByTeamId({ teamId });
    return this.deps.teamRepository.update({ id: teamId, data: { logoUrl: null } });
  }

  async delete({ teamId, userId }: Actor) {
    await this.requireRole({ teamId, userId }, MembershipRole.OWNER);
    // Avatar rows have no foreign key to Team, so the logo would otherwise outlive the team and stay served from /api/avatar.
    await this.deps.teamLogoRepository.deleteByTeamId({ teamId });
    await this.deps.teamRepository.delete({ id: teamId });
  }

  async inviteMember({
    teamId,
    userId,
    inviterName,
    email,
    role,
    locale,
  }: Actor & { inviterName: string; email: string; role: MembershipRole; locale: string }) {
    const { role: actorRole } = await this.requireRole({ teamId, userId }, MembershipRole.ADMIN);
    if (!canAssignRole(actorRole, role)) {
      throw ErrorWithCode.Factory.Forbidden("Only team owners can invite other owners");
    }

    const team = await this.deps.teamRepository.findById({ id: teamId });
    if (!team) throw ErrorWithCode.Factory.NotFound(`Team ${teamId} not found`);

    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await this.deps.userRepository.findByEmail({ email: normalizedEmail });

    if (existingUser) {
      const existingMembership = await this.deps.membershipRepository.findUniqueByUserIdAndTeamId({
        userId: existingUser.id,
        teamId,
      });
      if (existingMembership) {
        throw ErrorWithCode.Factory.BadRequest(
          existingMembership.accepted
            ? `${normalizedEmail} is already a member of this team`
            : `${normalizedEmail} has already been invited to this team`
        );
      }

      const membership = await this.deps.membershipRepository.createOne({
        teamId,
        userId: existingUser.id,
        role,
        accepted: false,
      });
      await this.sendInviteOrRollback(
        {
          to: normalizedEmail,
          teamName: team.name,
          inviterName,
          joinLink: `${WEBAPP_URL}/teams`,
          isExistingUser: true,
          locale: existingUser.locale ?? locale,
        },
        () =>
          this.deps.membershipRepository.deletePendingById({
            id: membership.id,
            teamId,
            userId: existingUser.id,
          })
      );
      return { status: "invited_existing_user" as const };
    }

    const token = randomBytes(32).toString("hex");
    const signupToken = await this.deps.inviteTokenRepository.create({
      identifier: normalizedEmail,
      token,
      teamId,
      expires: new Date(Date.now() + TEAM_INVITE_EXPIRY_DAYS * 24 * 60 * 60 * 1000),
      expiresInDays: TEAM_INVITE_EXPIRY_DAYS,
    });

    const joinLink = `${WEBAPP_URL}/signup?token=${token}&callbackUrl=${encodeURIComponent("/teams")}`;
    await this.sendInviteOrRollback(
      { to: normalizedEmail, teamName: team.name, inviterName, joinLink, isExistingUser: false, locale },
      () => this.deps.inviteTokenRepository.deleteById({ id: signupToken.id })
    );

    // Older links are removed only now, so a refused re-invite leaves the earlier one working.
    try {
      await this.deps.inviteTokenRepository.deleteByIdentifierAndTeamIdOlderThanId({
        identifier: normalizedEmail,
        teamId,
        id: signupToken.id,
      });
    } catch (error) {
      log.error("Failed to remove older invite tokens", { teamId, error });
    }
    return { status: "invited_new_user" as const };
  }

  async cancelPendingSignup({ teamId, userId, email }: Actor & { email: string }) {
    await this.requireRole({ teamId, userId }, MembershipRole.ADMIN);
    await this.deps.inviteTokenRepository.deleteByIdentifierAndTeamId({
      identifier: email.trim().toLowerCase(),
      teamId,
    });
  }

  async acceptInvite({ teamId, userId }: Actor) {
    await this.requirePendingInvite({ teamId, userId });
    await this.deps.membershipRepository.markAccepted({ teamId, userId });
    // Not transactional with markAccepted: a sync failure must not roll back or reject an accept that
    // already succeeded, otherwise the invite is consumed and the user could never retry it.
    try {
      await this.deps.hostSyncService.addAcceptedMemberToAssignAllEventTypes({ teamId, userId });
    } catch (error) {
      log.error("Host sync failed after accepting team invite", { teamId, userId, error });
    }
  }

  async declineInvite({ teamId, userId }: Actor) {
    await this.requirePendingInvite({ teamId, userId });
    await this.deps.membershipRepository.deleteByUserIdAndTeamId({ teamId, userId });
  }

  async removeMember({ teamId, userId, memberUserId }: Actor & { memberUserId: number }) {
    if (memberUserId === userId) {
      throw ErrorWithCode.Factory.BadRequest("Use leave team to remove yourself");
    }
    const { role: actorRole } = await this.requireRole({ teamId, userId }, MembershipRole.ADMIN);
    const target = await this.requireMembership({ teamId, userId: memberUserId });

    if (!canManageMember(actorRole, target.role)) {
      throw ErrorWithCode.Factory.Forbidden("You don't have permission to remove this member");
    }
    if (target.role === MembershipRole.OWNER && target.accepted) {
      await this.assertNotLastOwner(teamId);
    }

    await this.deps.membershipRepository.deleteByUserIdAndTeamId({ teamId, userId: memberUserId });
  }

  async leave({ teamId, userId }: Actor) {
    const { role } = await this.requireRole({ teamId, userId }, MembershipRole.MEMBER);
    if (role === MembershipRole.OWNER) {
      await this.assertNotLastOwner(teamId);
    }
    await this.deps.membershipRepository.deleteByUserIdAndTeamId({ teamId, userId });
  }

  async changeMemberRole({
    teamId,
    userId,
    memberUserId,
    role,
  }: Actor & { memberUserId: number; role: MembershipRole }) {
    const { role: actorRole } = await this.requireRole({ teamId, userId }, MembershipRole.ADMIN);
    const target = await this.requireMembership({ teamId, userId: memberUserId });

    const isSelf = memberUserId === userId;
    if (!isSelf && !canManageMember(actorRole, target.role)) {
      throw ErrorWithCode.Factory.Forbidden("You don't have permission to change this member's role");
    }
    if (!canAssignRole(actorRole, role)) {
      throw ErrorWithCode.Factory.Forbidden("Only team owners can assign the owner role");
    }
    if (target.role === role) return;

    if (target.role === MembershipRole.OWNER && target.accepted) {
      await this.assertNotLastOwner(teamId);
    }

    await this.deps.membershipRepository.updateRole({ teamId, userId: memberUserId, role });
  }

  // Without the rollback a failed email leaves an invite nobody received, and the
  // "already invited" check would then block the admin from retrying.
  private async sendInviteOrRollback(notification: TeamInviteNotification, rollback: () => Promise<void>) {
    try {
      await this.deps.inviteNotifier.sendInvite(notification);
    } catch (error) {
      try {
        await rollback();
      } catch (rollbackError) {
        log.error("Invite rollback failed, an orphaned invite row may remain", {
          isExistingUser: notification.isExistingUser,
          rollbackError,
        });
      }
      // The error is left out: the email layer has already logged its codes, and nothing else is safe to log.
      log.error("Team invite email failed", { isExistingUser: notification.isExistingUser });
      throw error;
    }
  }

  private async resolveAvailableSlug(rawSlug: string, excludeTeamId?: number): Promise<string> {
    const slug = slugify(rawSlug);
    if (!slug) throw ErrorWithCode.Factory.BadRequest("Team URL can't be empty");
    if (isReservedTeamSlugOnWrite(slug)) throw ErrorWithCode.Factory.BadRequest("team_slug_reserved");
    if (await this.deps.teamRepository.isSlugTaken({ slug, excludeTeamId })) {
      throw ErrorWithCode.Factory.BadRequest("slug_taken");
    }
    return slug;
  }

  private async requireMembership({ teamId, userId }: Actor) {
    const membership = await this.deps.membershipRepository.findUniqueByUserIdAndTeamId({ teamId, userId });
    if (!membership) {
      throw ErrorWithCode.Factory.NotFound(`User ${userId} is not a member of team ${teamId}`);
    }
    return membership;
  }

  // Organisations and sub-teams share the Team table; TeamRepository.findById excludes them,
  // so an org admin can't rename, delete or manage an org through this service.
  private async requirePlainTeam(teamId: number) {
    const team = await this.deps.teamRepository.findById({ id: teamId });
    if (!team) throw ErrorWithCode.Factory.NotFound(`Team ${teamId} not found`);
    return team;
  }

  private async requireRole(
    { teamId, userId }: Actor,
    required: MembershipRole
  ): Promise<{ role: MembershipRole; team: TeamDto }> {
    const team = await this.requirePlainTeam(teamId);
    const membership = await this.deps.membershipRepository.findUniqueByUserIdAndTeamId({ teamId, userId });
    // Pending invitees get the same answer as strangers so team existence isn't leaked.
    if (!membership || !membership.accepted) {
      throw ErrorWithCode.Factory.NotFound(`Team ${teamId} not found`);
    }
    if (!hasAtLeastRole(membership.role, required)) {
      throw ErrorWithCode.Factory.Forbidden(`This action requires the ${required} role in team ${teamId}`);
    }
    return { role: membership.role, team };
  }

  private async requirePendingInvite({ teamId, userId }: Actor) {
    await this.requirePlainTeam(teamId);
    const membership = await this.deps.membershipRepository.findUniqueByUserIdAndTeamId({ teamId, userId });
    if (!membership || membership.accepted) {
      throw ErrorWithCode.Factory.NotFound(`No pending invite to team ${teamId} for user ${userId}`);
    }
  }

  private async assertNotLastOwner(teamId: number) {
    const owners = await this.deps.membershipRepository.countAcceptedByTeamIdAndRole({
      teamId,
      role: MembershipRole.OWNER,
    });
    if (owners <= 1) {
      throw ErrorWithCode.Factory.BadRequest(
        "A team needs at least one owner. Make someone else an owner first, or delete the team."
      );
    }
  }
}
