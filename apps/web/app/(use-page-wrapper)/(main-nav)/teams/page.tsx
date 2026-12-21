import { getServerSession } from "@calcom/features/auth/lib/getServerSession";
import { buildLegacyRequest } from "@lib/buildLegacyCtx";
import { _generateMetadata, getTranslate } from "app/_utils";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NewTeamButton } from "~/teams/components/NewTeamDialog";
import TeamsListingView from "~/teams/views/teams-listing-view";
import { ShellMainAppDir } from "../ShellMainAppDir";

export const generateMetadata = async () => {
  return await _generateMetadata(
    (t) => t("teams"),
    (t) => t("teams_page_description"),
    undefined,
    undefined,
    "/teams"
  );
};

const Page = async () => {
  const t = await getTranslate();
  const session = await getServerSession({ req: buildLegacyRequest(await headers(), await cookies()) });
  if (!session?.user?.id) {
    return redirect("/auth/login?callbackUrl=/teams");
  }

  return (
    <ShellMainAppDir heading={t("teams")} subtitle={t("teams_page_description")} CTA={<NewTeamButton />}>
      <TeamsListingView />
    </ShellMainAppDir>
  );
};

export default Page;
