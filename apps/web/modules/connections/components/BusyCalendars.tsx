import { useLocale } from "@calcom/lib/hooks/useLocale";
import { trpc } from "@calcom/trpc/react";
import { Alert } from "@calcom/ui/components/alert";
import { Checkbox } from "@calcom/ui/components/form";
import { showToast } from "@calcom/ui/components/toast";
import { setCalendarSelected } from "@calcom/web/modules/calendars/lib/setCalendarSelected";
import { useMutation } from "@tanstack/react-query";
import { useId, useRef } from "react";
import {
  type BusyCalendar,
  type CalendarConnection,
  getBusyCalendars,
  withCalendarSelection,
} from "../lib/connections";
import { ConnectionsSection } from "./ConnectionsSection";

type Toggle = { calendar: BusyCalendar; isSelected: boolean };

/** Listing the calendars asks every provider, so a saved tick changes the cached list instead */
function useCalendarToggles(isRefreshing: boolean) {
  const { t } = useLocale();
  const { connectedCalendars } = trpc.useUtils().viewer.calendars;
  const pendingToggles = useRef(0);
  const isRefreshOwed = useRef(false);

  return {
    mutationFn: ({ calendar, isSelected }: Toggle) => setCalendarSelected(calendar, isSelected),
    onMutate: async () => {
      pendingToggles.current += 1;
      // A list already on its way could bring back the old tick, so it is asked for again afterwards
      if (isRefreshing) isRefreshOwed.current = true;
      await connectedCalendars.cancel();
    },
    onSuccess: (_result: void, { calendar, isSelected }: Toggle) => {
      connectedCalendars.setData(
        undefined,
        (data) => data && withCalendarSelection(data, calendar, isSelected)
      );
    },
    onError: () => showToast(t("calendar_choice_not_saved"), "error"),
    onSettled: () => {
      pendingToggles.current -= 1;
      if (pendingToggles.current > 0 || !isRefreshOwed.current) return;
      isRefreshOwed.current = false;
      connectedCalendars.invalidate();
    },
  };
}

function BusyCalendarOption({
  calendar,
  toggleOptions,
}: {
  calendar: BusyCalendar;
  toggleOptions: ReturnType<typeof useCalendarToggles>;
}) {
  const { t } = useLocale();
  const id = useId();
  const toggle = useMutation(toggleOptions);
  const isChecked = toggle.isPending ? toggle.variables.isSelected : calendar.isSelected;

  return (
    <li className="flex items-start gap-3 py-2">
      <Checkbox
        id={id}
        className="mt-0.5"
        aria-describedby={`${id}-source`}
        checked={isChecked}
        // Not disabled while saving, which would drop the keyboard focus
        onCheckedChange={(checked) => {
          if (!toggle.isPending) toggle.mutate({ calendar, isSelected: checked === true });
        }}
      />
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block cursor-pointer break-words font-medium text-emphasis text-sm">
          {calendar.name}
        </label>
        <p id={`${id}-source`} className="break-words text-sm text-subtle">
          {calendar.isMissing ? t("busy_calendar_missing", { app: calendar.source }) : calendar.source}
        </p>
      </div>
    </li>
  );
}

export function BusyCalendars({
  connections,
  isRefreshing,
}: {
  connections: CalendarConnection[];
  isRefreshing: boolean;
}) {
  const { t } = useLocale();
  const toggleOptions = useCalendarToggles(isRefreshing);
  const calendars = getBusyCalendars(connections, t("nameless_calendar"));
  if (!calendars.length) return null;
  // The ticks of a connection that can't be read are unknown, and they still block its owner's times
  const isEveryConnectionListed = connections.every(
    (connection) => !connection.error && connection.calendars
  );
  const isNothingChecked = isEveryConnectionListed && !calendars.some(({ isSelected }) => isSelected);

  return (
    <ConnectionsSection
      testId="busy-calendars"
      title={t("check_for_busy_times")}
      description={t("check_for_busy_times_description")}>
      {isNothingChecked && (
        <Alert severity="warning" className="mb-3" title={t("no_busy_calendar_checked")} />
      )}
      <ul>
        {calendars.map((calendar) => (
          <BusyCalendarOption key={calendar.key} calendar={calendar} toggleOptions={toggleOptions} />
        ))}
      </ul>
    </ConnectionsSection>
  );
}
