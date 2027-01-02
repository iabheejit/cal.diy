import { useLocale } from "@calcom/lib/hooks/useLocale";
import { trpc } from "@calcom/trpc/react";
import { reminderSchema } from "@calcom/trpc/server/routers/viewer/calendars/setDestinationReminder.schema";
import { Alert } from "@calcom/ui/components/alert";
import { Button } from "@calcom/ui/components/button";
import { Label } from "@calcom/ui/components/form";
import { Radio, RadioGroup, RadioIndicator } from "@calcom/ui/components/radio";
import { showToast } from "@calcom/ui/components/toast";
import { useId } from "react";
import { DestinationReminderSelector } from "../../../../../packages/platform/atoms/destination-calendar/DestinationReminderSelector";
import {
  type ConnectedCalendarsData,
  GOOGLE_CALENDAR_TYPE,
  getSaveTargetKey,
  getSaveTargets,
  type SaveTarget,
} from "../lib/connections";
import { ConnectionsSection } from "./ConnectionsSection";

export function useSaveBookingsTo() {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  return trpc.viewer.calendars.setDestinationCalendar.useMutation({
    onSuccess: () => utils.viewer.calendars.connectedCalendars.invalidate(),
    onError: () => showToast(t("calendar_choice_not_saved"), "error"),
  });
}

function ReminderSetting({ destination }: { destination: ConnectedCalendarsData["destinationCalendar"] }) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const setReminder = trpc.viewer.calendars.setDestinationReminder.useMutation({
    onSuccess: () => {
      showToast(t("reminder_updated"), "success");
      return utils.viewer.calendars.connectedCalendars.invalidate();
    },
    onError: () => showToast(t("error_updating_reminder"), "error"),
  });
  const { credentialId, integration } = destination;
  if (!credentialId) return null;

  const savedReminder = reminderSchema.safeParse(destination.customCalendarReminder);
  return (
    <div className="mt-4 border-subtle border-t pt-4">
      <Label className="mb-0">{t("default_reminder")}</Label>
      <p className="text-sm text-subtle">{t("default_reminder_description")}</p>
      <DestinationReminderSelector
        value={savedReminder.success ? savedReminder.data : null}
        onChange={(defaultReminder) => setReminder.mutate({ credentialId, integration, defaultReminder })}
        isPending={setReminder.isPending}
      />
    </div>
  );
}

function SaveTargetOption({ target }: { target: SaveTarget }) {
  const id = useId();
  return (
    <div className="flex items-start gap-2 py-2">
      <Radio id={id} value={target.key} aria-describedby={`${id}-source`}>
        <RadioIndicator />
      </Radio>
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block cursor-pointer break-words font-medium text-emphasis text-sm">
          {target.name}
        </label>
        <p id={`${id}-source`} className="break-words text-sm text-subtle">
          {target.source}
        </p>
      </div>
    </div>
  );
}

export function SaveBookingsTo({ data }: { data: ConnectedCalendarsData }) {
  const { t } = useLocale();
  const saveTo = useSaveBookingsTo();
  const { connectedCalendars: connections, destinationCalendar: destination } = data;
  if (!connections.length) return null;

  const targets = getSaveTargets(connections, t("nameless_calendar"));
  const savedKey = destination?.externalId ? getSaveTargetKey(destination) : undefined;
  const selectedKey = saveTo.isPending ? getSaveTargetKey(saveTo.variables) : savedKey;
  const isSavedCalendarListed = targets.some(({ key }) => key === savedKey);

  return (
    <ConnectionsSection
      testId="save-bookings-to"
      title={t("save_bookings_here")}
      description={t("save_bookings_here_description")}>
      {!isSavedCalendarListed && (
        <Alert
          severity="warning"
          className="mb-3"
          title={savedKey ? t("saved_calendar_unavailable") : t("no_calendar_for_bookings")}
        />
      )}
      {targets.length > 0 && (
        <RadioGroup
          aria-label={t("save_bookings_here")}
          value={selectedKey ?? ""}
          onValueChange={(key) => {
            // Ignored instead of disabled while saving, which would drop the keyboard focus
            if (saveTo.isPending) return;
            const target = targets.find((item) => item.key === key);
            if (target) saveTo.mutate({ integration: target.integration, externalId: target.externalId });
          }}>
          {targets.map((target) => (
            <SaveTargetOption key={target.key} target={target} />
          ))}
        </RadioGroup>
      )}
      {isSavedCalendarListed && destination.integration === GOOGLE_CALENDAR_TYPE && (
        <ReminderSetting destination={destination} />
      )}
    </ConnectionsSection>
  );
}

/** Google only adds a Meet link to an event in one of its own calendars */
export function GoogleMeetNotice({ data }: { data: ConnectedCalendarsData }) {
  const { t } = useLocale();
  const saveTo = useSaveBookingsTo();
  const targets = getSaveTargets(data.connectedCalendars, t("nameless_calendar"));
  const googleTargets = targets.filter(({ integration }) => integration === GOOGLE_CALENDAR_TYPE);
  const google = googleTargets.find(({ isPrimary }) => isPrimary) ?? googleTargets[0];
  if (!google) return null;

  const destination = data.destinationCalendar;
  const isSavedToGoogle =
    !!destination?.externalId && googleTargets.some(({ key }) => key === getSaveTargetKey(destination));
  if (isSavedToGoogle) {
    return (
      <Alert severity="info" title={t("google_meet_ready")} message={t("google_meet_ready_description")} />
    );
  }

  return (
    <Alert
      severity="warning"
      title={t("google_meet_not_ready")}
      message={
        <div className="stack-y-3">
          <p>{t("google_meet_not_ready_description")}</p>
          <Button
            color="secondary"
            loading={saveTo.isPending}
            onClick={() => saveTo.mutate({ integration: google.integration, externalId: google.externalId })}>
            {t("save_to_google_instead")}
          </Button>
        </div>
      }
    />
  );
}
