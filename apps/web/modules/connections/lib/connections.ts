import type { RouterOutputs } from "@calcom/trpc/react";

export type ConnectedCalendarsData = RouterOutputs["viewer"]["calendars"]["connectedCalendars"];
export type CalendarConnection = ConnectedCalendarsData["connectedCalendars"][number];
export type AppItem = RouterOutputs["viewer"]["apps"]["integrations"]["items"][number];
type ListedCalendar = NonNullable<CalendarConnection["calendars"]>[number];

export const GOOGLE_CALENDAR_TYPE = "google_calendar";
export const GOOGLE_MEET_SLUG = "google-meet";
const CAL_VIDEO_SLUG = "daily-video";

// Always offered when the administrator has switched them on. Other calendars are added through the app store.
const OFFERED_CALENDAR_TYPES = [GOOGLE_CALENDAR_TYPE, "zoho_calendar"];

/**
 * `expired` needs a new sign-in. `unreadable` may be a passing problem at the provider, and the provider
 * refuses a second sign-in while the connection is still valid, so it is retried instead.
 */
export type ConnectionStatus = "connected" | "expired" | "unreadable";

export function getConnectionStatus(
  connection: CalendarConnection,
  expiredCredentialIds: ReadonlySet<number>
): ConnectionStatus {
  if (expiredCredentialIds.has(connection.credentialId)) return "expired";
  if (connection.error || !connection.calendars) return "unreadable";
  return "connected";
}

export function getExpiredCredentialIds(apps: AppItem[]): Set<number> {
  return new Set(apps.flatMap((app) => app.invalidCredentialIds));
}

export function getOfferedCalendarApps(apps: AppItem[], connections: CalendarConnection[]): AppItem[] {
  const connectedTypes = new Set(connections.map(({ integration }) => integration.type));
  return OFFERED_CALENDAR_TYPES.flatMap((type) => {
    const app = apps.find((item) => item.type === type);
    return app && !connectedTypes.has(app.type) ? [app] : [];
  });
}

export type BusyCalendar = {
  key: string;
  externalId: string;
  integration: string;
  credentialId: number;
  delegationCredentialId: string | null;
  name: string;
  source: string;
  isSelected: boolean;
  isMissing: boolean;
};

function describeSource(connection: CalendarConnection) {
  const email = connection.primary?.email;
  return email ? `${connection.integration.name} · ${email}` : connection.integration.name;
}

export function getBusyCalendars(connections: CalendarConnection[], unnamed: string): BusyCalendar[] {
  return connections.flatMap((connection) => {
    const toBusyCalendar = (calendar: ListedCalendar, isMissing: boolean): BusyCalendar => ({
      key: `${connection.credentialId}:${calendar.externalId}`,
      externalId: calendar.externalId,
      integration: connection.integration.type,
      credentialId: calendar.credentialId,
      delegationCredentialId: connection.delegationCredentialId ?? null,
      name: calendar.name || unnamed,
      source: describeSource(connection),
      isSelected: calendar.isSelected,
      isMissing,
    });
    return [
      ...(connection.calendars ?? []).map((calendar) => toBusyCalendar(calendar, false)),
      ...(connection.missingCalendars ?? []).map((calendar) => toBusyCalendar(calendar, true)),
    ];
  });
}

export type SaveTarget = {
  key: string;
  externalId: string;
  integration: string;
  credentialId: number;
  isPrimary: boolean;
  name: string;
  source: string;
};

export const getSaveTargetKey = (calendar: { integration: string; externalId: string }) =>
  `${calendar.integration}:${calendar.externalId}`;

export function getSaveTargets(connections: CalendarConnection[], unnamed: string): SaveTarget[] {
  const targets = new Map<string, SaveTarget>();
  // The server saves through a delegated connection when two can reach the same calendar
  const ordered = [...connections].sort(
    (a, b) => Number(!!b.delegationCredentialId) - Number(!!a.delegationCredentialId)
  );
  for (const connection of ordered) {
    for (const calendar of connection.calendars ?? []) {
      const integration = connection.integration.type;
      const key = getSaveTargetKey({ integration, externalId: calendar.externalId });
      if (calendar.readOnly || targets.has(key)) continue;
      targets.set(key, {
        key,
        externalId: calendar.externalId,
        integration,
        credentialId: calendar.credentialId,
        isPrimary: !!calendar.primary,
        name: calendar.name || unnamed,
        source: describeSource(connection),
      });
    }
  }
  return Array.from(targets.values());
}

/**
 * Returns new data, so that the query cache notices the change. The server keeps one choice per calendar,
 * so it applies to every connection that lists the calendar.
 */
export function withCalendarSelection(
  data: ConnectedCalendarsData,
  { externalId, integration }: Pick<BusyCalendar, "externalId" | "integration">,
  isSelected: boolean
): ConnectedCalendarsData {
  return {
    ...data,
    connectedCalendars: data.connectedCalendars.map((connection) => {
      if (connection.integration.type !== integration) return connection;
      return {
        ...connection,
        calendars: connection.calendars?.map((calendar) =>
          calendar.externalId === externalId ? { ...calendar, isSelected } : calendar
        ),
        missingCalendars: connection.missingCalendars?.filter(
          (calendar) => calendar.externalId !== externalId
        ),
      };
    }),
  };
}

export type VideoStatus = "connected" | "expired" | "needs_google_calendar";

export function getVideoStatus(app: AppItem, hasGoogleCalendar: boolean): VideoStatus {
  if (app.slug === GOOGLE_MEET_SLUG && !hasGoogleCalendar) return "needs_google_calendar";
  const hasWorkingCredential =
    app.isGlobal ||
    app.teams.length > 0 ||
    app.userCredentialIds.some((id) => !app.invalidCredentialIds.includes(id));
  return hasWorkingCredential ? "connected" : "expired";
}

/** Apps that need the person's own link are set on the video settings page, which asks for it */
export function canBeDefaultVideo(app: AppItem, hasGoogleCalendar: boolean): boolean {
  return (
    getVideoStatus(app, hasGoogleCalendar) === "connected" && app.appData?.location?.linkType !== "static"
  );
}

/** As in getDefaultLocations, Cal Video is used when the chosen app is missing, if it is set up */
export function getDefaultVideoSlug(apps: AppItem[], chosenSlug: string | undefined): string | undefined {
  const installed = new Set(apps.map(({ slug }) => slug));
  return [chosenSlug, CAL_VIDEO_SLUG].find((slug) => slug !== undefined && installed.has(slug));
}
