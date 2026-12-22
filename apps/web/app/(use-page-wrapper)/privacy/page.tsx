import { _generateMetadata } from "app/_utils";
import PrivacyView from "~/legal/privacy-view";

export const generateMetadata = async () =>
  await _generateMetadata(
    (t) => t("privacy_policy"),
    () => "",
    undefined,
    undefined,
    "/privacy"
  );

export default function Page() {
  return <PrivacyView />;
}
