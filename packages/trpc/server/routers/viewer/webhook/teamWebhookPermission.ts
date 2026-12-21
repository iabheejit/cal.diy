import { getTeamPermissionService } from "@calcom/features/teams/di/TeamPermissionService.container";
import { MembershipRole } from "@calcom/prisma/enums";
import { TRPCError } from "@trpc/server";

type TeamWebhookPermission = "webhook.create" | "webhook.read" | "webhook.update" | "webhook.delete";

// Team webhooks carry the signing secret and redirect booking payloads, so even reads are admin-only.
export async function assertTeamWebhookPermission({
  userId,
  teamId,
  permission,
}: {
  userId: number;
  teamId: number;
  permission: TeamWebhookPermission;
}): Promise<void> {
  const allowed = await getTeamPermissionService().checkPermission({
    userId,
    teamId,
    permission,
    fallbackRoles: [MembershipRole.ADMIN, MembershipRole.OWNER],
  });

  if (!allowed) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You don't have permission to manage this team's webhooks",
    });
  }
}
