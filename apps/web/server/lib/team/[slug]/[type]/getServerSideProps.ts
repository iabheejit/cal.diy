import { getServerSession } from "@calcom/features/auth/lib/getServerSession";
import { EventRepository } from "@calcom/features/eventtypes/repositories/EventRepository";
import { getTeamPublicService } from "@calcom/features/teams/di/TeamPublicService.container";
import slugify from "@calcom/lib/slugify";
import { SchedulingType } from "@calcom/prisma/enums";
import {
  processReschedule,
  processSeatedEvent,
  type Props as UserTypeProps,
} from "@server/lib/[user]/[type]/getServerSideProps";
import type { GetServerSidePropsContext } from "next";
import { z } from "zod";

const paramsSchema = z.object({
  slug: z.string().min(1),
  type: z.string().transform((s) => slugify(s)),
});

export type TeamTypeProps = UserTypeProps & {
  isTeamEvent: true;
  branding: {
    theme: string | null;
    brandColor: string | null;
    darkBrandColor: string | null;
  };
};

export const getServerSideProps = async (context: GetServerSidePropsContext) => {
  const parsed = paramsSchema.safeParse(context.params);
  if (!parsed.success) return { notFound: true } as const;
  const { slug: teamSlug, type: eventSlug } = parsed.data;

  const team = await getTeamPublicService().getPublicSummary({ slug: teamSlug });
  if (!team) return { notFound: true } as const;

  const session = await getServerSession({ req: context.req });
  const { rescheduleUid, bookingUid } = context.query;
  const allowRescheduleForCancelledBooking = context.query.allowRescheduleForCancelledBooking === "true";

  const eventData = await EventRepository.getPublicEvent(
    {
      username: team.slug,
      eventSlug,
      isTeamEvent: true,
      org: null,
      fromRedirectOfNonOrgLink: false,
    },
    session?.user?.id
  );

  // getPublicEvent only matches on team slug, so ownership, visibility and scheduling type are
  // re-checked here against the resolved team row.
  if (
    !eventData ||
    eventData.hidden ||
    eventData.teamId !== team.id ||
    eventData.schedulingType === SchedulingType.MANAGED
  ) {
    return { notFound: true } as const;
  }

  const props: TeamTypeProps = {
    eventData,
    user: team.slug,
    slug: eventSlug,
    isBrandingHidden: false,
    isSEOIndexable: true,
    themeBasis: team.slug,
    bookingUid: bookingUid ? `${bookingUid}` : null,
    rescheduleUid: null,
    orgBannerUrl: null,
    isTeamEvent: true,
    branding: { theme: team.theme, brandColor: team.brandColor, darkBrandColor: team.darkBrandColor },
  };

  if (rescheduleUid) {
    const result = await processReschedule({
      props,
      rescheduleUid,
      session,
      allowRescheduleForCancelledBooking,
    });
    if (result) return result;
  } else if (bookingUid) {
    const result = await processSeatedEvent({ props, bookingUid, allowRescheduleForCancelledBooking });
    if (result) return result;
  }

  return { props };
};
