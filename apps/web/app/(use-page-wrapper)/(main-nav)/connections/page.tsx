import { getServerSession } from "@calcom/features/auth/lib/getServerSession";
import { buildLegacyRequest } from "@lib/buildLegacyCtx";
import { _generateMetadata, getTranslate } from "app/_utils";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import ConnectionsView from "~/connections/views/connections-view";
import { ShellMainAppDir } from "../ShellMainAppDir";

export const generateMetadata = async () => {
  return await _generateMetadata(
    (t) => t("connections"),
    (t) => t("connections_description"),
    undefined,
    undefined,
    "/connections"
  );
};

const Page = async () => {
  const t = await getTranslate();
  const session = await getServerSession({ req: buildLegacyRequest(await headers(), await cookies()) });
  if (!session?.user?.id) {
    return redirect("/auth/login?callbackUrl=/connections");
  }

  return (
    <ShellMainAppDir heading={t("connections")} subtitle={t("connections_description")}>
      <ConnectionsView />
    </ShellMainAppDir>
  );
};

export default Page;
