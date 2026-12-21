import { updateTriggerForExistingBookings } from "@calcom/features/webhooks/lib/scheduleTrigger";
import { validateUrlForSSRFSync } from "@calcom/lib/ssrfProtection";
import { prisma } from "@calcom/prisma";
import type { Prisma, Webhook } from "@calcom/prisma/client";
import { EventTypeMetaDataSchema } from "@calcom/prisma/zod-utils";
import type { TrpcSessionUser } from "@calcom/trpc/server/types";
import { TRPCError } from "@trpc/server";
import { v4 } from "uuid";
import type { TCreateInputSchema } from "./create.schema";
import { assertTeamWebhookPermission } from "./teamWebhookPermission";

type CreateOptions = {
  ctx: {
    user: NonNullable<TrpcSessionUser>;
  };
  input: TCreateInputSchema;
};

export const createHandler = async ({ ctx, input }: CreateOptions) => {
  const { user } = ctx;

  if (input.teamId) {
    await assertTeamWebhookPermission({
      userId: user.id,
      teamId: input.teamId,
      permission: "webhook.create",
    });

    if (input.eventTypeId) {
      const eventType = await prisma.eventType.findUnique({
        where: { id: input.eventTypeId },
        select: { teamId: true },
      });
      if (eventType?.teamId !== input.teamId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Event type does not belong to this team" });
      }
    }
  }

  const validation = validateUrlForSSRFSync(input.subscriberUrl);
  if (!validation.isValid) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Webhook URL is not allowed: ${validation.error}`,
    });
  }

  const { webhookId: _webhookId, ...inputWithoutWebhookId } = input;
  const webhookBase = { id: v4(), ...inputWithoutWebhookId };
  if (input.platform && user.role !== "ADMIN") {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  }

  // Prisma rejects mixing the `user` relation with scalar foreign keys (teamId/eventTypeId), so the
  // user is only connected for personal webhooks and every other owner is expressed as scalars.
  const isPersonal = !input.platform && !input.eventTypeId && !input.teamId;
  const webhookData: Prisma.WebhookCreateInput | Prisma.WebhookUncheckedCreateInput = isPersonal
    ? { ...webhookBase, user: { connect: { id: user.id } } }
    : webhookBase;

  if (input.eventTypeId) {
    const parentManagedEvt = await prisma.eventType.findFirst({
      where: {
        id: input.eventTypeId,
        parentId: {
          not: null,
        },
      },
      select: {
        parentId: true,
        metadata: true,
      },
    });

    if (parentManagedEvt?.parentId) {
      const isLocked = !EventTypeMetaDataSchema.parse(parentManagedEvt.metadata)?.managedEventConfig
        ?.unlockedFields?.webhooks;
      if (isLocked) {
        throw new TRPCError({ code: "UNAUTHORIZED" });
      }
    }
  }

  let newWebhook: Webhook;
  try {
    newWebhook = await prisma.webhook.create({
      data: webhookData,
    });
  } catch (error) {
    // Avoid printing raw prisma error on frontend
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Failed to create webhook" });
  }

  await updateTriggerForExistingBookings(newWebhook, [], newWebhook.eventTriggers);

  return newWebhook;
};
