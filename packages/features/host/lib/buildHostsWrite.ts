import { SchedulingType } from "@calcom/prisma/enums";

export const DEFAULT_HOST_PRIORITY = 2;
export const DEFAULT_HOST_WEIGHT = 100;

export type HostLocationInput = {
  type: string;
  credentialId?: number | null;
  link?: string | null;
  address?: string | null;
  phoneNumber?: string | null;
};

export type HostWriteInput = {
  userId: number;
  isFixed?: boolean;
  priority?: number | null;
  weight?: number | null;
  scheduleId?: number | null;
  groupId?: string | null;
  location?: HostLocationInput | null;
};

export type ExistingHost = {
  userId: number;
  isFixed?: boolean | null;
  priority?: number | null;
  weight?: number | null;
};

type HostLocationCreate = {
  type: string;
  credentialId: number | null | undefined;
  link: string | null | undefined;
  address: string | null | undefined;
  phoneNumber: string | null | undefined;
};

type HostCreateData = {
  userId: number;
  isFixed: boolean;
  priority: number;
  weight: number;
  groupId: string | null | undefined;
  scheduleId: number | null;
  location?: { create: HostLocationCreate };
};

type HostUpdateData = {
  isFixed: boolean | undefined;
  priority: number;
  weight: number;
  scheduleId: number | null | undefined;
  groupId: string | null | undefined;
  location?: { upsert: { create: HostLocationCreate; update: HostLocationCreate } };
};

export type HostsNestedWrite = {
  deleteMany: { OR: { userId: number; eventTypeId: number }[] };
  create: HostCreateData[];
  update: {
    where: { userId_eventTypeId: { userId: number; eventTypeId: number } };
    data: HostUpdateData;
  }[];
};

export type BuildHostsWriteParams = {
  existingHosts: ExistingHost[];
  inputHosts: HostWriteInput[] | undefined;
  effectiveSchedulingType: SchedulingType | null | undefined;
  acceptedMemberIds: number[];
  assignAllTeamMembers: boolean;
  eventTypeId: number;
};

export type BuildHostsWriteResult =
  | { ok: false; code: "HOST_NOT_TEAM_MEMBER" }
  | {
      ok: true;
      write: HostsNestedWrite;
      hostLocationDeletions: { userId: number; eventTypeId: number }[];
    };

const toLocationData = (location: HostLocationInput): HostLocationCreate => ({
  type: location.type,
  credentialId: location.credentialId,
  link: location.link,
  address: location.address,
  phoneNumber: location.phoneNumber,
});

export function isTeamSchedulingType(
  schedulingType: SchedulingType | null | undefined
): schedulingType is typeof SchedulingType.ROUND_ROBIN | typeof SchedulingType.COLLECTIVE {
  return schedulingType === SchedulingType.ROUND_ROBIN || schedulingType === SchedulingType.COLLECTIVE;
}

// When assigning all members, input hosts only contribute per-user settings; falling back to the stored
// values keeps a save that omits hosts from resetting priorities/weights back to defaults.
function expandToAcceptedMembers(
  acceptedMemberIds: number[],
  inputHosts: HostWriteInput[] | undefined,
  existingHosts: ExistingHost[]
): HostWriteInput[] {
  const inputByUser = new Map((inputHosts ?? []).map((host) => [host.userId, host]));
  const existingByUser = new Map(existingHosts.map((host) => [host.userId, host]));

  return acceptedMemberIds.map((userId) => {
    const fromInput = inputByUser.get(userId);
    if (fromInput) {
      const existing = existingByUser.get(userId);
      return {
        ...fromInput,
        isFixed: fromInput.isFixed ?? existing?.isFixed ?? undefined,
        priority: fromInput.priority ?? existing?.priority,
        weight: fromInput.weight ?? existing?.weight,
      };
    }
    const existing = existingByUser.get(userId);
    return {
      userId,
      isFixed: existing?.isFixed ?? undefined,
      priority: existing?.priority,
      weight: existing?.weight,
    };
  });
}

export function buildHostsWrite({
  existingHosts: oldHosts,
  inputHosts,
  effectiveSchedulingType,
  acceptedMemberIds,
  assignAllTeamMembers,
  eventTypeId,
}: BuildHostsWriteParams): BuildHostsWriteResult {
  // Last entry wins so a repeated userId never produces two rows for the unique (userId, eventTypeId) key.
  const dedupedInput = inputHosts
    ? Array.from(new Map(inputHosts.map((host) => [host.userId, host])).values())
    : undefined;
  const hosts = assignAllTeamMembers
    ? expandToAcceptedMembers(acceptedMemberIds, dedupedInput, oldHosts)
    : (dedupedInput ?? []);

  // With assignAll the hosts are derived from the accepted members, so non-member input is dropped.
  if (!assignAllTeamMembers) {
    const memberIdSet = new Set(acceptedMemberIds);
    if (!hosts.every((host) => memberIdSet.has(host.userId))) {
      return { ok: false, code: "HOST_NOT_TEAM_MEMBER" };
    }
  }

  const isCollective = effectiveSchedulingType === SchedulingType.COLLECTIVE;
  const oldHostsSet = new Set(oldHosts.map((oldHost) => oldHost.userId));
  const newHostsSet = new Set(hosts.map((host) => host.userId));

  const hostsToUpdate = hosts.filter((host) => oldHostsSet.has(host.userId));
  const hostsToCreate = hosts.filter((host) => !oldHostsSet.has(host.userId));
  const removedHosts = oldHosts.filter((oldHost) => !newHostsSet.has(oldHost.userId));
  const hostLocationDeletions = hostsToUpdate
    .filter((host) => host.location === null)
    .map((host) => ({ userId: host.userId, eventTypeId }));

  const write: HostsNestedWrite = {
    deleteMany: {
      OR: removedHosts.map((host) => ({ userId: host.userId, eventTypeId })),
    },
    create: hostsToCreate.map((host) => {
      const hostData: HostCreateData = {
        userId: host.userId,
        isFixed: isCollective || host.isFixed || false,
        priority: host.priority ?? DEFAULT_HOST_PRIORITY,
        weight: host.weight ?? DEFAULT_HOST_WEIGHT,
        groupId: host.groupId,
        scheduleId: host.scheduleId ?? null,
      };
      if (host.location) {
        hostData.location = { create: toLocationData(host.location) };
      }
      return hostData;
    }),
    update: hostsToUpdate.map((host) => {
      const updateData: HostUpdateData = {
        isFixed: isCollective || host.isFixed,
        priority: host.priority ?? DEFAULT_HOST_PRIORITY,
        weight: host.weight ?? DEFAULT_HOST_WEIGHT,
        scheduleId: host.scheduleId === undefined ? undefined : host.scheduleId,
        groupId: host.groupId,
      };
      if (host.location) {
        updateData.location = {
          upsert: { create: toLocationData(host.location), update: toLocationData(host.location) },
        };
      }
      return {
        where: { userId_eventTypeId: { userId: host.userId, eventTypeId } },
        data: updateData,
      };
    }),
  };

  return { ok: true, write, hostLocationDeletions };
}
