import { getTeamPublicService } from "@calcom/features/teams/di/TeamPublicService.container";
import { markdownToSafeHTML } from "@calcom/lib/markdownToSafeHTML";
import { stripMarkdown } from "@calcom/lib/stripMarkdown";
import type { GetServerSidePropsContext } from "next";
import { z } from "zod";

const paramsSchema = z.object({ slug: z.string().min(1) });

export const getServerSideProps = async (context: GetServerSidePropsContext) => {
  const parsed = paramsSchema.safeParse(context.params);
  if (!parsed.success) return { notFound: true } as const;

  const team = await getTeamPublicService().getPublicProfile({ slug: parsed.data.slug });
  if (!team) return { notFound: true } as const;

  return {
    props: {
      team,
      safeBio: markdownToSafeHTML(team.bio) || "",
      markdownStrippedBio: stripMarkdown(team.bio || ""),
    },
  };
};
