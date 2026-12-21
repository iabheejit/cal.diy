import type { CheckedSelectOption } from "@calcom/features/eventtypes/components/CheckedTeamSelect";
import type { Host } from "@calcom/features/eventtypes/lib/types";
import { DEFAULT_HOST_PRIORITY, DEFAULT_HOST_WEIGHT } from "@calcom/features/host/lib/buildHostsWrite";

export type AssignmentMember = {
  id: number;
  name: string | null;
  email: string;
  avatar: string;
  defaultScheduleId?: number | null;
};

export const toMemberOption = (member: AssignmentMember): CheckedSelectOption => ({
  value: String(member.id),
  label: member.name || member.email,
  avatar: member.avatar,
  defaultScheduleId: member.defaultScheduleId ?? null,
  groupId: null,
});

// An existing host's scheduleId (including an explicit null) is the admin's choice; only new hosts
// get the member's default schedule.
export const buildHost = ({
  userId,
  isFixed,
  existing,
  scheduleId,
}: {
  userId: number;
  isFixed: boolean;
  existing?: Partial<Host>;
  scheduleId?: number | null;
}): Host => ({
  userId,
  isFixed,
  priority: existing?.priority ?? DEFAULT_HOST_PRIORITY,
  weight: existing?.weight ?? DEFAULT_HOST_WEIGHT,
  scheduleId: existing?.scheduleId !== undefined ? existing.scheduleId : (scheduleId ?? null),
  groupId: existing?.groupId ?? null,
});

export const hostsToOptions = (hosts: Host[], members: AssignmentMember[]): CheckedSelectOption[] => {
  const membersById = new Map(members.map((member) => [member.id, member]));
  return hosts.flatMap((host) => {
    const member = membersById.get(host.userId);
    if (!member) return [];
    return [
      {
        ...toMemberOption(member),
        isFixed: host.isFixed,
        priority: host.priority,
        weight: host.weight,
        groupId: null,
      },
    ];
  });
};

export const optionsToHosts = ({
  options,
  isFixed,
  existingHosts,
}: {
  options: readonly CheckedSelectOption[];
  isFixed: boolean;
  existingHosts: Host[];
}): Host[] => {
  const existingByUserId = new Map(existingHosts.map((host) => [host.userId, host]));
  return options.map((option) => {
    const userId = Number(option.value);
    return buildHost({
      userId,
      isFixed,
      existing: {
        ...existingByUserId.get(userId),
        priority: option.priority ?? existingByUserId.get(userId)?.priority,
        weight: option.weight ?? existingByUserId.get(userId)?.weight,
      },
      scheduleId: option.defaultScheduleId,
    });
  });
};

export const hostsForAllMembers = ({
  members,
  existingHosts,
  isFixedByDefault,
}: {
  members: AssignmentMember[];
  existingHosts: Host[];
  isFixedByDefault: boolean;
}): Host[] => {
  const existingByUserId = new Map(existingHosts.map((host) => [host.userId, host]));
  return members.map((member) => {
    const existing = existingByUserId.get(member.id);
    return buildHost({
      userId: member.id,
      isFixed: isFixedByDefault || (existing?.isFixed ?? false),
      existing,
      scheduleId: member.defaultScheduleId,
    });
  });
};
