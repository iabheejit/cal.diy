import ServerTrans from "@calcom/lib/components/ServerTrans";
import {
  APP_NAME,
  HAS_OWN_LEGAL_PAGES,
  WEBSITE_PRIVACY_POLICY_URL,
  WEBSITE_TERMS_URL,
} from "@calcom/lib/constants";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import Link from "next/link";

export function TermsNotice({ className }: { className?: string }) {
  const { t } = useLocale();
  // The URL constants fall back to cal.com, whose terms are not an agreement with this installation.
  if (!HAS_OWN_LEGAL_PAGES) return null;

  return (
    <div className={className} data-testid="terms-notice">
      <ServerTrans
        t={t}
        i18nKey="signing_up_terms"
        values={{ appName: APP_NAME }}
        components={[
          <Link
            className="text-emphasis hover:underline"
            key="terms"
            href={WEBSITE_TERMS_URL}
            target="_blank">
            Terms
          </Link>,
          <Link
            className="text-emphasis hover:underline"
            key="privacy"
            href={WEBSITE_PRIVACY_POLICY_URL}
            target="_blank">
            Privacy Policy.
          </Link>,
        ]}
      />
    </div>
  );
}
