import { MembershipRole } from "@calcom/prisma/enums";

type WebhookWithSecret = { secret: string | null };

// Signing secrets let the holder forge webhook deliveries, so plain team members must not receive them.
export function maskEventTypeWebhookSecrets<T extends WebhookWithSecret>({
  webhooks,
  isTeamEvent,
  viewerRole,
}: {
  webhooks: T[];
  isTeamEvent: boolean;
  viewerRole: MembershipRole | null;
}): T[] {
  if (!isTeamEvent) return webhooks;
  if (viewerRole === MembershipRole.ADMIN || viewerRole === MembershipRole.OWNER) return webhooks;
  return webhooks.map((webhook) => ({ ...webhook, secret: null }));
}
