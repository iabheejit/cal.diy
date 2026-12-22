import { useLocale } from "@calcom/lib/hooks/useLocale";
import { TopBanner } from "@calcom/ui/components/top-banner";
import Link from "next/link";

export type TeamInviteBannerProps = { data: number };

function TeamInviteBanner({ data: inviteCount }: TeamInviteBannerProps) {
  const { t } = useLocale();

  if (inviteCount <= 0) return null;

  return (
    <TopBanner
      icon="users"
      text={t("team_invite_banner", { count: inviteCount })}
      actions={
        <Link href="/teams" className="text-emphasis border-b border-current">
          {t("view_team_invites")}
        </Link>
      }
    />
  );
}

export default TeamInviteBanner;
