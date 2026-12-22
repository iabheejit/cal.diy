import type { CredentialForCalendarService } from "@calcom/types/Credential";

type BaseHostUser = {
  id: number;
  email?: string;
  credentials: CredentialForCalendarService[];
};

// Generic so callers keep the full user shape they pass in; the service only reads id and email.
export type QualifiedHost<TUser extends BaseHostUser = BaseHostUser> = {
  user: TUser;
  isFixed?: boolean;
  groupId?: string | null;
};

export type QualifiedHostsResult<TUser extends BaseHostUser = BaseHostUser> = {
  qualifiedRRHosts: QualifiedHost<TUser>[];
  allFallbackRRHosts: QualifiedHost<TUser>[];
  fixedHosts: QualifiedHost<TUser>[];
};

type EventTypeHost<TUser extends BaseHostUser = BaseHostUser> = {
  isFixed: boolean;
  user: TUser;
  groupId?: string | null;
};

export type FindQualifiedHostsInput<TUser extends BaseHostUser = BaseHostUser> = {
  eventType: {
    teamId?: number | null;
    schedulingType?: string | null;
    hosts?: EventTypeHost<TUser>[];
    users?: TUser[];
  };
  contactOwnerEmail?: string | null;
  routedTeamMemberIds?: number[] | null;
  rescheduleUid?: string | null;
  rrHostSubsetIds?: number[];
};

const emptyResult = <TUser extends BaseHostUser>(): QualifiedHostsResult<TUser> => ({
  qualifiedRRHosts: [],
  allFallbackRRHosts: [],
  fixedHosts: [],
});

export class QualifiedHostsService {
  async findQualifiedHostsWithDelegationCredentials<TUser extends BaseHostUser>(
    input: FindQualifiedHostsInput<TUser>
  ): Promise<QualifiedHostsResult<TUser>> {
    const { eventType, contactOwnerEmail, routedTeamMemberIds } = input;
    const hosts = eventType.hosts ?? [];
    const users = eventType.users ?? [];

    if (hosts.length > 0) {
      return this.splitHosts({
        hosts,
        isRoundRobin: eventType.schedulingType === "ROUND_ROBIN",
        contactOwnerEmail,
        routedTeamMemberIds: routedTeamMemberIds ?? [],
      });
    }

    // A team event without host rows must never fall back to the legacy `users` relation or to all
    // team members, otherwise a mis-configured event would silently book arbitrary members.
    if (eventType.teamId) {
      return emptyResult();
    }

    return {
      qualifiedRRHosts: [],
      allFallbackRRHosts: [],
      fixedHosts: users.map((user) => ({ user, isFixed: true, groupId: null })),
    };
  }

  private splitHosts<TUser extends BaseHostUser>({
    hosts,
    isRoundRobin,
    contactOwnerEmail,
    routedTeamMemberIds,
  }: {
    hosts: EventTypeHost<TUser>[];
    isRoundRobin: boolean;
    contactOwnerEmail?: string | null;
    routedTeamMemberIds: number[];
  }): QualifiedHostsResult<TUser> {
    const fixedHosts: QualifiedHost<TUser>[] = [];
    const allRRHosts: QualifiedHost<TUser>[] = [];

    for (const host of hosts) {
      const qualifiedHost: QualifiedHost<TUser> = {
        user: host.user,
        isFixed: host.isFixed,
        groupId: host.groupId ?? null,
      };
      if (host.isFixed || !isRoundRobin) {
        fixedHosts.push(qualifiedHost);
      } else {
        allRRHosts.push(qualifiedHost);
      }
    }

    let qualifiedRRHosts = allRRHosts;

    if (contactOwnerEmail) {
      const contactOwnerHosts = allRRHosts.filter((host) => host.user.email === contactOwnerEmail);
      if (contactOwnerHosts.length > 0) qualifiedRRHosts = contactOwnerHosts;
    } else if (routedTeamMemberIds.length > 0) {
      const routedIds = new Set(routedTeamMemberIds);
      const routedHosts = allRRHosts.filter((host) => routedIds.has(host.user.id));
      if (routedHosts.length > 0) qualifiedRRHosts = routedHosts;
    }

    return { qualifiedRRHosts, allFallbackRRHosts: allRRHosts, fixedHosts };
  }
}
