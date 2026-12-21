import { checkRateLimitAndThrowError } from "@calcom/lib/checkRateLimitAndThrowError";
import authedProcedure from "../../../procedures/authedProcedure";
import { router } from "../../../trpc";
import {
  ZCancelPendingSignupInputSchema,
  ZChangeMemberRoleInputSchema,
  ZCreateTeamInputSchema,
  ZInviteMemberInputSchema,
  ZRemoveMemberInputSchema,
  ZTeamIdInputSchema,
  ZUpdateTeamInputSchema,
  ZUploadTeamLogoInputSchema,
} from "./teams.schema";

async function teamService() {
  const { getTeamService } = await import("@calcom/features/teams/di/TeamService.container");
  return getTeamService();
}

// Team management is cheap per call, but without a cap one account can churn memberships and emails.
async function rateLimitTeamMutation(userId: number) {
  await checkRateLimitAndThrowError({ rateLimitingType: "common", identifier: `teamMutation:${userId}` });
}

export const teamsRouter = router({
  list: authedProcedure.query(async ({ ctx }) => {
    return (await teamService()).listForUser({ userId: ctx.user.id });
  }),

  get: authedProcedure.input(ZTeamIdInputSchema).query(async ({ ctx, input }) => {
    return (await teamService()).getForMember({ teamId: input.teamId, userId: ctx.user.id });
  }),

  create: authedProcedure.input(ZCreateTeamInputSchema).mutation(async ({ ctx, input }) => {
    await checkRateLimitAndThrowError({ identifier: `teamCreate:${ctx.user.id}` });
    return (await teamService()).create({ userId: ctx.user.id, ...input });
  }),

  update: authedProcedure.input(ZUpdateTeamInputSchema).mutation(async ({ ctx, input }) => {
    await rateLimitTeamMutation(ctx.user.id);
    const { teamId, ...data } = input;
    return (await teamService()).update({ teamId, userId: ctx.user.id, data });
  }),

  uploadLogo: authedProcedure.input(ZUploadTeamLogoInputSchema).mutation(async ({ ctx, input }) => {
    await rateLimitTeamMutation(ctx.user.id);
    return (await teamService()).uploadLogo({ teamId: input.teamId, userId: ctx.user.id, logo: input.logo });
  }),

  removeLogo: authedProcedure.input(ZTeamIdInputSchema).mutation(async ({ ctx, input }) => {
    await rateLimitTeamMutation(ctx.user.id);
    return (await teamService()).removeLogo({ teamId: input.teamId, userId: ctx.user.id });
  }),

  delete: authedProcedure.input(ZTeamIdInputSchema).mutation(async ({ ctx, input }) => {
    await rateLimitTeamMutation(ctx.user.id);
    await (await teamService()).delete({ teamId: input.teamId, userId: ctx.user.id });
    return { teamId: input.teamId };
  }),

  inviteMember: authedProcedure.input(ZInviteMemberInputSchema).mutation(async ({ ctx, input }) => {
    await checkRateLimitAndThrowError({ identifier: `teamInvite:${ctx.user.id}` });
    return (await teamService()).inviteMember({
      teamId: input.teamId,
      userId: ctx.user.id,
      inviterName: ctx.user.name || ctx.user.username || ctx.user.email,
      email: input.email,
      role: input.role,
      locale: ctx.user.locale ?? "en",
    });
  }),

  cancelPendingSignup: authedProcedure
    .input(ZCancelPendingSignupInputSchema)
    .mutation(async ({ ctx, input }) => {
      await rateLimitTeamMutation(ctx.user.id);
      await (await teamService()).cancelPendingSignup({ ...input, userId: ctx.user.id });
      return { email: input.email };
    }),

  acceptInvite: authedProcedure.input(ZTeamIdInputSchema).mutation(async ({ ctx, input }) => {
    await rateLimitTeamMutation(ctx.user.id);
    await (await teamService()).acceptInvite({ teamId: input.teamId, userId: ctx.user.id });
    return { teamId: input.teamId };
  }),

  declineInvite: authedProcedure.input(ZTeamIdInputSchema).mutation(async ({ ctx, input }) => {
    await rateLimitTeamMutation(ctx.user.id);
    await (await teamService()).declineInvite({ teamId: input.teamId, userId: ctx.user.id });
    return { teamId: input.teamId };
  }),

  removeMember: authedProcedure.input(ZRemoveMemberInputSchema).mutation(async ({ ctx, input }) => {
    await rateLimitTeamMutation(ctx.user.id);
    await (await teamService()).removeMember({ ...input, userId: ctx.user.id });
    return { memberUserId: input.memberUserId };
  }),

  changeMemberRole: authedProcedure.input(ZChangeMemberRoleInputSchema).mutation(async ({ ctx, input }) => {
    await rateLimitTeamMutation(ctx.user.id);
    await (await teamService()).changeMemberRole({ ...input, userId: ctx.user.id });
    return { memberUserId: input.memberUserId, role: input.role };
  }),

  leave: authedProcedure.input(ZTeamIdInputSchema).mutation(async ({ ctx, input }) => {
    await rateLimitTeamMutation(ctx.user.id);
    await (await teamService()).leave({ teamId: input.teamId, userId: ctx.user.id });
    return { teamId: input.teamId };
  }),
});
