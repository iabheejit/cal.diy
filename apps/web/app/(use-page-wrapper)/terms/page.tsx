import { _generateMetadata } from "app/_utils";
import TermsView from "~/legal/terms-view";

export const generateMetadata = async () =>
  await _generateMetadata(
    (t) => t("terms"),
    () => "",
    undefined,
    undefined,
    "/terms"
  );

export default function Page() {
  return <TermsView />;
}
