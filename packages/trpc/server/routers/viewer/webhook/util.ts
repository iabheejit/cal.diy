import { prisma } from "@calcom/prisma";
import { TRPCError } from "@trpc/server";
import authedProcedure from "../../../procedures/authedProcedure";
import { assertTeamWebhookPermission } from "./teamWebhookPermission";
import { webhookIdAndEventTypeIdSchema } from "./types";

type WebhookEventTypePermission = "webhook.create" | "webhook.read" | "webhook.update" | "webhook.delete";

const assertEventTypeWebhookAccess = async ({
  eventType,
  userId,
  permission,
}: {
  eventType: { userId: number | null; teamId: number | null };
  userId: number;
  permission: WebhookEventTypePermission;
}) => {
  if (eventType.teamId) {
    await assertTeamWebhookPermission({ userId, teamId: eventType.teamId, permission });
    return;
  }
  if (eventType.userId !== userId) {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
};

export const createWebhookProcedure = () => {
  return authedProcedure.input(webhookIdAndEventTypeIdSchema.optional()).use(async ({ ctx, input, next }) => {
    if (!input) return next();

    const { id, webhookId, eventTypeId } = input;
    const lookupId = id || webhookId;

    if (lookupId) {
      // Check if user is authorized to edit webhook
      const webhook = await prisma.webhook.findUnique({
        where: { id: lookupId },
        select: {
          id: true,
          userId: true,
          eventTypeId: true,
        },
      });

      if (!webhook) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      if (eventTypeId && eventTypeId !== webhook.eventTypeId) {
        throw new TRPCError({ code: "UNAUTHORIZED" });
      }

      if (webhook.eventTypeId) {
        const eventType = await prisma.eventType.findUnique({
          where: { id: webhook.eventTypeId },
          select: { id: true, userId: true, teamId: true },
        });

        if (!eventType) {
          throw new TRPCError({ code: "NOT_FOUND" });
        }

        await assertEventTypeWebhookAccess({
          eventType,
          userId: ctx.user.id,
          permission: "webhook.update",
        });
      } else if (webhook.userId && webhook.userId !== ctx.user.id) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }
    } else if (eventTypeId) {
      const eventType = await prisma.eventType.findUnique({
        where: { id: eventTypeId },
        select: { id: true, userId: true, teamId: true },
      });

      if (!eventType) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }

      await assertEventTypeWebhookAccess({
        eventType,
        userId: ctx.user.id,
        permission: "webhook.create",
      });
    }

    return next();
  });
};

export const webhookProcedure = createWebhookProcedure();
