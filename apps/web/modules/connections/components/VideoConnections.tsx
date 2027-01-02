import { useLocale } from "@calcom/lib/hooks/useLocale";
import { trpc } from "@calcom/trpc/react";
import { Badge } from "@calcom/ui/components/badge";
import { Button } from "@calcom/ui/components/button";
import { showToast } from "@calcom/ui/components/toast";
import Link from "next/link";
import { type AppItem, canBeDefaultVideo, getDefaultVideoSlug, getVideoStatus } from "../lib/connections";
import { ConnectButton } from "./ConnectButton";
import { ConnectionRow } from "./ConnectionRow";
import { ConnectionsSection } from "./ConnectionsSection";
import { DisconnectButton } from "./DisconnectButton";

export function VideoConnections({
  apps,
  chosenDefaultSlug,
  hasGoogleCalendar,
}: {
  apps: AppItem[];
  chosenDefaultSlug: string | undefined;
  hasGoogleCalendar: boolean;
}) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const setDefault = trpc.viewer.apps.updateUserDefaultConferencingApp.useMutation({
    onSuccess: () => utils.viewer.apps.getUsersDefaultConferencingApp.invalidate(),
    onError: () => showToast(t("video_default_not_saved"), "error"),
  });
  const defaultSlug = getDefaultVideoSlug(apps, chosenDefaultSlug);
  const descriptionKey = defaultSlug
    ? "video_meetings_description"
    : apps.some((app) => canBeDefaultVideo(app, hasGoogleCalendar))
      ? "video_meetings_no_default"
      : "video_meetings_nothing_to_choose";

  return (
    <ConnectionsSection
      testId="video-connections"
      title={t("video_meetings")}
      description={t(descriptionKey)}
      action={
        <Button color="secondary" StartIcon="plus" href="/apps/categories/conferencing">
          {t("add_video_app")}
        </Button>
      }>
      {apps.length === 0 ? (
        <p className="text-sm text-subtle">{t("no_video_app_connected")}</p>
      ) : (
        <ul className="divide-y divide-subtle">
          {apps.map((app) => {
            const status = getVideoStatus(app, hasGoogleCalendar);
            const isDefault = app.slug === defaultSlug;
            const credentialId =
              app.userCredentialIds.find((id) => app.invalidCredentialIds.includes(id)) ??
              app.userCredentialIds[0];
            return (
              <ConnectionRow
                key={app.slug}
                testId={`connection-${app.slug}`}
                name={app.name}
                logo={app.logo}
                status={status === "connected" ? "connected" : "attention"}
                badge={isDefault && <Badge variant="gray">{t("default")}</Badge>}
                problem={
                  status === "needs_google_calendar"
                    ? t("meet_needs_google_calendar")
                    : status === "expired"
                      ? t("video_connection_expired")
                      : undefined
                }
                actions={
                  <>
                    {status === "expired" && (
                      <ConnectButton type={app.type} name={app.name} label={t("reconnect")} />
                    )}
                    {!isDefault && canBeDefaultVideo(app, hasGoogleCalendar) && (
                      <Button
                        color="secondary"
                        aria-label={`${t("set_as_default")}: ${app.name}`}
                        loading={setDefault.isPending && setDefault.variables.appSlug === app.slug}
                        disabled={setDefault.isPending}
                        onClick={() => setDefault.mutate({ appSlug: app.slug })}>
                        {t("set_as_default")}
                      </Button>
                    )}
                    {!app.isGlobal && credentialId !== undefined && (
                      <DisconnectButton
                        credentialId={credentialId}
                        name={app.name}
                        consequence={t("disconnect_video_consequence")}
                      />
                    )}
                  </>
                }
              />
            );
          })}
        </ul>
      )}
      <p className="mt-4 text-sm">
        <Link href="/settings/my-account/conferencing" className="text-emphasis underline">
          {t("more_video_options")}
        </Link>
      </p>
    </ConnectionsSection>
  );
}
