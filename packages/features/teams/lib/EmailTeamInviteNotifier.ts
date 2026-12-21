import { sendTeamInviteEmail } from "@calcom/emails/organization-email-service";
import { getTranslation } from "@calcom/i18n/server";
import type { ITeamInviteNotifier, TeamInviteNotification } from "./TeamInviteNotifier";

export class EmailTeamInviteNotifier implements ITeamInviteNotifier {
  async sendInvite(notification: TeamInviteNotification): Promise<void> {
    const translation = await getTranslation(notification.locale, "common");
    await sendTeamInviteEmail({
      language: translation,
      from: notification.inviterName,
      to: notification.to,
      teamName: notification.teamName,
      joinLink: notification.joinLink,
      isCalcomMember: notification.isExistingUser,
      isAutoJoin: false,
      isOrg: false,
      parentTeamName: undefined,
      isExistingUserMovedToOrg: false,
      prevLink: null,
      newLink: null,
    });
  }
}
