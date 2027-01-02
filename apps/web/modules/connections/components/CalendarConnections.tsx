import { useLocale } from "@calcom/lib/hooks/useLocale";
import { Button } from "@calcom/ui/components/button";
import {
  type AppItem,
  type CalendarConnection,
  GOOGLE_CALENDAR_TYPE,
  getConnectionStatus,
  getOfferedCalendarApps,
} from "../lib/connections";
import { ConnectButton } from "./ConnectButton";
import { ConnectionRow } from "./ConnectionRow";
import { ConnectionsSection } from "./ConnectionsSection";
import { DisconnectButton } from "./DisconnectButton";

export function CalendarConnections({
  connections,
  apps,
  expiredCredentialIds,
  onRetry,
  isRetrying,
  hasGoogleMeet,
}: {
  connections: CalendarConnection[];
  apps: AppItem[];
  expiredCredentialIds: ReadonlySet<number>;
  onRetry: () => void;
  isRetrying: boolean;
  hasGoogleMeet: boolean;
}) {
  const { t } = useLocale();
  const workingTypes = new Set(
    connections
      .filter((connection) => getConnectionStatus(connection, expiredCredentialIds) === "connected")
      .map(({ integration }) => integration.type)
  );
  const offered = getOfferedCalendarApps(apps, connections);

  return (
    <ConnectionsSection
      testId="calendar-connections"
      title={t("your_calendars")}
      description={t("your_calendars_description")}
      action={
        <Button color="secondary" StartIcon="plus" href="/apps/categories/calendar">
          {t("add_another_calendar")}
        </Button>
      }>
      {connections.length + offered.length === 0 ? (
        <p className="text-sm text-subtle">{t("no_calendar_connected")}</p>
      ) : (
        <ul className="divide-y divide-subtle">
          {connections.map((connection) => {
            const { integration, credentialId, delegationCredentialId } = connection;
            const status = getConnectionStatus(connection, expiredCredentialIds);
            const email = connection.primary?.email;
            const meetHint =
              integration.type === GOOGLE_CALENDAR_TYPE && hasGoogleMeet
                ? t("also_creates_meet_links")
                : null;
            return (
              <ConnectionRow
                key={credentialId}
                testId={`connection-${integration.slug}`}
                name={integration.name}
                logo={integration.logo}
                subtitle={status === "connected" ? [email, meetHint].filter(Boolean).join(" · ") : undefined}
                status={status === "connected" ? "connected" : "attention"}
                problem={
                  status === "expired"
                    ? // Signing in again adds a new connection and leaves this one behind
                      t(
                        workingTypes.has(integration.type)
                          ? "calendar_connection_replaced"
                          : "calendar_connection_expired"
                      )
                    : status === "unreadable"
                      ? t("calendar_connection_unreadable")
                      : undefined
                }
                actions={
                  <>
                    {status === "expired" && (
                      <ConnectButton type={integration.type} name={integration.name} label={t("reconnect")} />
                    )}
                    {status === "unreadable" && (
                      <Button
                        color="secondary"
                        aria-label={`${t("try_again")}: ${integration.name}`}
                        loading={isRetrying}
                        onClick={onRetry}>
                        {t("try_again")}
                      </Button>
                    )}
                    {!delegationCredentialId && (
                      <DisconnectButton
                        credentialId={credentialId}
                        name={email ? `${integration.name} (${email})` : integration.name}
                        consequence={t("disconnect_calendar_consequence")}
                      />
                    )}
                  </>
                }
              />
            );
          })}
          {offered.map((app) => (
            <ConnectionRow
              key={app.slug}
              testId={`connection-${app.slug}`}
              name={app.name}
              logo={app.logo}
              subtitle={t("not_connected")}
              status="available"
              actions={<ConnectButton type={app.type} name={app.name} label={t("connect")} />}
            />
          ))}
        </ul>
      )}
    </ConnectionsSection>
  );
}
