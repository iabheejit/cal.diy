import { updateTriggerForExistingBookings } from "@calcom/features/webhooks/lib/scheduleTrigger";
import { prisma } from "@calcom/prisma";
import type { Prisma } from "@calcom/prisma/client";
import type { TrpcSessionUser } from "@calcom/trpc/server/types";
import type { TDeleteInputSchema } from "./delete.schema";
import { assertTeamWebhookPermission } from "./teamWebhookPermission";

type DeleteOptions = {
  ctx: {
    user: NonNullable<TrpcSessionUser>;
  };
  input: TDeleteInputSchema;
};

export const deleteHandler = async ({ ctx, input }: DeleteOptions) => {
  const { id } = input;

  const where: Prisma.WebhookWhereInput = { AND: [{ id: id }] };

  // Trust the stored teamId, not input.teamId, which the caller controls.
  const existing = await prisma.webhook.findUnique({ where: { id }, select: { teamId: true } });

  if (existing?.teamId) {
    await assertTeamWebhookPermission({
      userId: ctx.user.id,
      teamId: existing.teamId,
      permission: "webhook.delete",
    });
  }

  // Team webhooks are authorized by the permission check above, not by personal ownership.
  if (Array.isArray(where.AND) && !existing?.teamId) {
    if (input.eventTypeId) {
      where.AND.push({ eventTypeId: input.eventTypeId });
    } else if (ctx.user.role === "ADMIN") {
      where.AND.push({ OR: [{ platform: true }, { userId: ctx.user.id }] });
    } else {
      where.AND.push({ userId: ctx.user.id });
    }
  }

  const webhookToDelete = await prisma.webhook.findFirst({
    where,
  });

  if (webhookToDelete) {
    await prisma.webhook.delete({
      where: {
        id: webhookToDelete.id,
      },
    });

    await updateTriggerForExistingBookings(webhookToDelete, webhookToDelete.eventTriggers, []);
  }

  return {
    id,
  };
};
