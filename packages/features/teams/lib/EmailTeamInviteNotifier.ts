import { sendTeamInviteEmail } from "@calcom/emails/organization-email-service";
import { getTranslation } from "@calcom/i18n/server";
import { ErrorWithCode } from "@calcom/lib/errors";
import type { ITeamInviteNotifier, TeamInviteNotification } from "./TeamInviteNotifier";

export class EmailTeamInviteNotifier implements ITeamInviteNotifier {
  async sendInvite(notification: TeamInviteNotification): Promise<void> {
    try {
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
    } catch {
      // The original error is dropped on purpose: this one reaches the browser, and mail errors can quote the join link.
      throw ErrorWithCode.Factory.InternalServerError("team_invite_email_failed");
    }
  }
}
