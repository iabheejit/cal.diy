import { getWebhookFeature } from "@calcom/features/di/webhooks/containers/webhook";
import type { TrpcSessionUser } from "@calcom/trpc/server/types";
import type { TGetInputSchema } from "./get.schema";
import { assertTeamWebhookPermission } from "./teamWebhookPermission";

type GetOptions = {
  ctx: {
    user: NonNullable<TrpcSessionUser>;
  };
  input: TGetInputSchema;
};

export const getHandler = async ({ ctx, input }: GetOptions) => {
  const { repository: webhookRepository } = getWebhookFeature();
  const webhook = await webhookRepository.findByWebhookId(input.id || input.webhookId);

  if (webhook.teamId) {
    await assertTeamWebhookPermission({
      userId: ctx.user.id,
      teamId: webhook.teamId,
      permission: "webhook.read",
    });
  }

  return webhook;
};
