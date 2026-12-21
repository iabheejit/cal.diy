import { WEBAPP_URL } from "@calcom/lib/constants";
import { buildLegacyCtx, decodeParams } from "@lib/buildLegacyCtx";
import { getServerSideProps } from "@server/lib/team/[slug]/getServerSideProps";
import type { PageProps } from "app/_types";
import { generateMeetingMetadata } from "app/_utils";
import { withAppDirSsr } from "app/WithAppDirSsr";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import type { PageProps as LegacyPageProps } from "~/teams/views/team-public-view";
import LegacyPage from "~/teams/views/team-public-view";

const getData: (ctx: ReturnType<typeof buildLegacyCtx>) => Promise<LegacyPageProps> =
  withAppDirSsr<LegacyPageProps>(getServerSideProps);

const ServerPage = async ({ params, searchParams }: PageProps): Promise<JSX.Element> => {
  const props = await getData(
    buildLegacyCtx(await headers(), await cookies(), await params, await searchParams)
  );

  return <LegacyPage {...props} />;
};

export const generateMetadata = async ({ params, searchParams }: PageProps): Promise<Metadata> => {
  const props = await getData(
    buildLegacyCtx(await headers(), await cookies(), await params, await searchParams)
  );
  const { team, markdownStrippedBio } = props;

  const metadata = await generateMeetingMetadata(
    {
      title: markdownStrippedBio,
      profile: { name: team.name, image: team.logoUrl ?? "" },
      users: [],
    },
    () => team.name,
    () => markdownStrippedBio,
    false,
    WEBAPP_URL,
    `/team/${decodeParams(await params).slug}`
  );

  return metadata;
};

export default ServerPage;
