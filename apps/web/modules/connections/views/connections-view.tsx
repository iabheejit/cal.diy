"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import { trpc } from "@calcom/trpc/react";
import { Alert } from "@calcom/ui/components/alert";
import { Button } from "@calcom/ui/components/button";
import { SkeletonContainer, SkeletonText } from "@calcom/ui/components/skeleton";
import { useOAuthErrorToast } from "@lib/hooks/useOAuthErrorToast";
import { BusyCalendars } from "../components/BusyCalendars";
import { CalendarConnections } from "../components/CalendarConnections";
import { GoogleMeetNotice, SaveBookingsTo } from "../components/SaveBookingsTo";
import { VideoConnections } from "../components/VideoConnections";
import { GOOGLE_CALENDAR_TYPE, GOOGLE_MEET_SLUG, getExpiredCredentialIds } from "../lib/connections";

function ConnectionsSkeleton() {
  return (
    <SkeletonContainer>
      <div className="stack-y-6" data-testid="connections-loading">
        {[0, 1].map((section) => (
          <div key={section} className="stack-y-4 rounded-xl border border-subtle p-6">
            <SkeletonText className="h-5 w-40" />
            <SkeletonText className="h-10 w-full" />
            <SkeletonText className="h-10 w-full" />
          </div>
        ))}
      </div>
    </SkeletonContainer>
  );
}

export default function ConnectionsView() {
  const { t } = useLocale();
  useOAuthErrorToast();

  const calendars = trpc.viewer.calendars.connectedCalendars.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  // Listing the calendars is what finds out that a connection has expired, so the apps are read after it
  const calendarApps = trpc.viewer.apps.integrations.useQuery(
    { variant: "calendar", onlyInstalled: false },
    { enabled: !calendars.isPending }
  );
  const videoApps = trpc.viewer.apps.integrations.useQuery({ variant: "conferencing", onlyInstalled: true });
  const defaultVideo = trpc.viewer.apps.getUsersDefaultConferencingApp.useQuery();

  // Without the default only its badge is missing, so it does not hold up the page
  const queries = [calendars, calendarApps, videoApps];
  const retry = async () => {
    await calendars.refetch();
    await Promise.all([calendarApps.refetch(), videoApps.refetch(), defaultVideo.refetch()]);
  };

  if (queries.some((query) => query.isError && !query.data)) {
    return (
      <Alert
        severity="error"
        title={t("connections_not_loaded")}
        actions={
          <Button color="secondary" loading={queries.some((query) => query.isFetching)} onClick={retry}>
            {t("try_again")}
          </Button>
        }
      />
    );
  }
  if (!calendars.data || !calendarApps.data || !videoApps.data || defaultVideo.isPending) {
    return <ConnectionsSkeleton />;
  }

  const connections = calendars.data.connectedCalendars;
  const hasGoogleMeet = videoApps.data.items.some(({ slug }) => slug === GOOGLE_MEET_SLUG);

  return (
    <div className="stack-y-6">
      <CalendarConnections
        connections={connections}
        apps={calendarApps.data.items}
        expiredCredentialIds={getExpiredCredentialIds(calendarApps.data.items)}
        onRetry={retry}
        isRetrying={calendars.isRefetching}
        hasGoogleMeet={hasGoogleMeet}
      />
      {connections.length > 0 && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <BusyCalendars connections={connections} isRefreshing={calendars.isFetching} />
          <SaveBookingsTo data={calendars.data} />
        </div>
      )}
      {hasGoogleMeet && <GoogleMeetNotice data={calendars.data} />}
      <VideoConnections
        apps={videoApps.data.items}
        chosenDefaultSlug={defaultVideo.data?.appSlug}
        hasGoogleCalendar={connections.some(({ integration }) => integration.type === GOOGLE_CALENDAR_TYPE)}
      />
    </div>
  );
}
