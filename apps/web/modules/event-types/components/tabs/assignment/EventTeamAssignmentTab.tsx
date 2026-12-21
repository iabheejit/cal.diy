"use client";

import AssignAllTeamMembers from "@calcom/features/eventtypes/components/AssignAllTeamMembers";
import type { CheckedSelectOption } from "@calcom/features/eventtypes/components/CheckedTeamSelect";
import { CheckedTeamSelect } from "@calcom/features/eventtypes/components/CheckedTeamSelect";
import type { EventTypeSetupProps, FormValues } from "@calcom/features/eventtypes/lib/types";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { SchedulingType } from "@calcom/prisma/enums";
import classNames from "@calcom/ui/classNames";
import { SettingsToggle } from "@calcom/ui/components/form/switch/SettingsToggle";
import Link from "next/link";
import { type Dispatch, type SetStateAction, useId } from "react";
import { Controller, useFormContext } from "react-hook-form";
import {
  type AssignmentMember,
  hostsForAllMembers,
  hostsToOptions,
  optionsToHosts,
  toMemberOption,
} from "./assignmentHosts";

export type EventTeamAssignmentTabCustomClassNames = {
  container?: string;
  schedulingTypeContainer?: string;
  hostsContainer?: string;
};

export type EventTeamAssignmentTabProps = {
  orgId?: number | null;
  teamMembers: AssignmentMember[];
  team?: EventTypeSetupProps["team"];
  eventType?: EventTypeSetupProps["eventType"];
  customClassNames?: EventTeamAssignmentTabCustomClassNames;
};

const SCHEDULING_TYPE_CHOICES = [
  {
    value: SchedulingType.COLLECTIVE,
    labelKey: "collective",
    descriptionKey: "assignment_collective_description",
  },
  {
    value: SchedulingType.ROUND_ROBIN,
    labelKey: "round_robin",
    descriptionKey: "assignment_round_robin_description",
  },
] as const;

const EventTeamAssignmentTab = ({
  teamMembers,
  eventType,
  customClassNames,
}: EventTeamAssignmentTabProps) => {
  const { t } = useLocale();
  const hostsLabelId = useId();
  const fixedHostsLabelId = useId();
  const rrHostsLabelId = useId();
  const schedulingTypeLabelId = useId();
  const { watch, setValue } = useFormContext<FormValues>();
  const schedulingType = watch("schedulingType");
  const hosts = watch("hosts") ?? [];
  const isRRWeightsEnabled = watch("isRRWeightsEnabled");
  const assignAllTeamMembers = !!watch("assignAllTeamMembers");
  const setAssignAllTeamMembers: Dispatch<SetStateAction<boolean>> = (next) =>
    setValue("assignAllTeamMembers", typeof next === "function" ? next(assignAllTeamMembers) : next, {
      shouldDirty: true,
    });

  const setHosts = (next: FormValues["hosts"]) => setValue("hosts", next, { shouldDirty: true });

  if (schedulingType === SchedulingType.MANAGED) {
    return (
      <p className="text-subtle text-sm" data-testid="managed-assignment-note">
        {t("assignment_managed_unsupported")}
      </p>
    );
  }

  const isCollective = schedulingType === SchedulingType.COLLECTIVE;
  // Org child teams can list pending members here (getEventTypeById); the server validates hosts on save
  // and org teams are out of scope for this fork, so the picker does not filter by acceptance.
  const memberOptions = teamMembers.map(toMemberOption);

  const onSchedulingTypeChange = (next: SchedulingType) => {
    if (next === schedulingType) return;
    setValue("schedulingType", next, { shouldDirty: true });
    if (next === SchedulingType.COLLECTIVE) {
      setHosts(hosts.map((host) => ({ ...host, isFixed: true })));
      return;
    }
    // Collective hosts are all fixed; a round-robin event with only fixed hosts would never rotate.
    if (schedulingType === SchedulingType.COLLECTIVE) {
      setHosts(hosts.map((host) => ({ ...host, isFixed: false })));
    }
  };

  const onAssignAllActive = () => {
    setHosts(
      hostsForAllMembers({ members: teamMembers, existingHosts: hosts, isFixedByDefault: isCollective })
    );
  };

  const teamId = eventType?.team?.id;
  const hasNoHosts = !assignAllTeamMembers && hosts.length === 0;

  const fixedHosts = hosts.filter((host) => host.isFixed);
  const rrHosts = hosts.filter((host) => !host.isFixed);

  const optionsExcluding = (otherListHosts: typeof hosts): CheckedSelectOption[] => {
    const taken = new Set(otherListHosts.map((host) => String(host.userId)));
    return memberOptions.filter((option) => !taken.has(option.value));
  };

  const onListChange = (listIsFixed: boolean, selected: readonly CheckedSelectOption[]) => {
    const otherList = hosts.filter((host) => host.isFixed !== listIsFixed);
    setHosts([
      ...otherList,
      ...optionsToHosts({ options: selected, isFixed: listIsFixed, existingHosts: hosts }),
    ]);
  };

  return (
    <div
      className={classNames("flex flex-col gap-6", customClassNames?.container)}
      data-testid="team-assignment-tab">
      <div className={classNames("flex flex-col gap-2", customClassNames?.schedulingTypeContainer)}>
        <p id={schedulingTypeLabelId} className="text-emphasis text-sm font-medium">
          {t("scheduling_type")}
        </p>
        <div
          role="radiogroup"
          aria-labelledby={schedulingTypeLabelId}
          className="flex flex-col gap-2 sm:flex-row">
          {SCHEDULING_TYPE_CHOICES.map((choice) => (
            <label
              key={choice.value}
              className="border-subtle flex flex-1 cursor-pointer items-start gap-3 rounded-md border p-3">
              <input
                type="radio"
                name="schedulingType"
                value={choice.value}
                checked={schedulingType === choice.value}
                onChange={() => onSchedulingTypeChange(choice.value)}
                data-testid={`scheduling-type-${choice.value}`}
                className="mt-1"
              />
              <span>
                <span className="text-emphasis block text-sm font-medium">{t(choice.labelKey)}</span>
                <span className="text-subtle block text-sm">{t(choice.descriptionKey)}</span>
              </span>
            </label>
          ))}
        </div>
      </div>

      <AssignAllTeamMembers
        assignAllTeamMembers={assignAllTeamMembers}
        setAssignAllTeamMembers={setAssignAllTeamMembers}
        onActive={onAssignAllActive}
      />

      {teamMembers.length === 0 && (
        <p className="text-subtle text-sm" data-testid="no-team-members-hint">
          {t("no_team_members_to_assign")}{" "}
          {teamId ? (
            <Link
              href={`/settings/teams/${teamId}/members`}
              className="text-emphasis underline"
              data-testid="invite-team-members-link">
              {t("invite_team_members")}
            </Link>
          ) : null}
        </p>
      )}

      {hasNoHosts && (
        <p role="status" className="text-attention text-sm" data-testid="no-hosts-notice">
          {t("no_hosts_assigned_event_not_bookable")}
        </p>
      )}

      {!assignAllTeamMembers && (
        <div className={classNames("flex flex-col gap-6", customClassNames?.hostsContainer)}>
          {isCollective ? (
            <div data-testid="collective-hosts">
              <p id={hostsLabelId} className="text-emphasis mb-2 text-sm font-medium">
                {t("hosts")}
              </p>
              <CheckedTeamSelect
                aria-labelledby={hostsLabelId}
                isRRWeightsEnabled={false}
                options={memberOptions}
                value={hostsToOptions(hosts, teamMembers)}
                onChange={(selected) => onListChange(true, selected)}
                groupId={null}
                placeholder={t("add_members")}
              />
            </div>
          ) : (
            <>
              <div data-testid="fixed-hosts">
                <p id={fixedHostsLabelId} className="text-emphasis mb-2 text-sm font-medium">
                  {t("fixed_hosts")}
                </p>
                <CheckedTeamSelect
                  aria-labelledby={fixedHostsLabelId}
                  isRRWeightsEnabled={false}
                  options={optionsExcluding(rrHosts)}
                  value={hostsToOptions(fixedHosts, teamMembers)}
                  onChange={(selected) => onListChange(true, selected)}
                  groupId={null}
                  placeholder={t("add_fixed_hosts")}
                />
              </div>
              <div data-testid="round-robin-hosts">
                <p id={rrHostsLabelId} className="text-emphasis mb-2 text-sm font-medium">
                  {t("round_robin_hosts")}
                </p>
                <CheckedTeamSelect
                  aria-labelledby={rrHostsLabelId}
                  isRRWeightsEnabled={isRRWeightsEnabled}
                  options={optionsExcluding(fixedHosts)}
                  value={hostsToOptions(rrHosts, teamMembers)}
                  onChange={(selected) => onListChange(false, selected)}
                  groupId={null}
                  placeholder={t("add_members")}
                />
              </div>
            </>
          )}
        </div>
      )}

      {schedulingType === SchedulingType.ROUND_ROBIN && (
        <>
          <Controller<FormValues, "isRRWeightsEnabled">
            name="isRRWeightsEnabled"
            render={({ field: { value, onChange } }) => (
              <SettingsToggle
                data-testid="enable-weights-toggle"
                title={t("enable_weights")}
                checked={!!value}
                onCheckedChange={(checked) => onChange(checked)}
              />
            )}
          />
          <Controller<FormValues, "rescheduleWithSameRoundRobinHost">
            name="rescheduleWithSameRoundRobinHost"
            render={({ field: { value, onChange } }) => (
              <SettingsToggle
                data-testid="reschedule-same-rr-host-toggle"
                title={t("reschedule_with_same_round_robin_host_title")}
                description={t("reschedule_with_same_round_robin_host_description")}
                checked={!!value}
                onCheckedChange={(checked) => onChange(checked)}
              />
            )}
          />
        </>
      )}
    </div>
  );
};

export default EventTeamAssignmentTab;
