export type TeamInviteNotification = {
  to: string;
  teamName: string;
  inviterName: string;
  joinLink: string;
  isExistingUser: boolean;
  locale: string;
};

export interface ITeamInviteNotifier {
  sendInvite(notification: TeamInviteNotification): Promise<void>;
}
