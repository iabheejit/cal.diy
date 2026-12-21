import type { CredentialForCalendarService } from "@calcom/types/Credential";

export type QualifiedHost = {
  user: {
    id: number;
    email?: string;
    credentials: CredentialForCalendarService[];
  };
  isFixed?: boolean;
  groupId?: string | null;
};

export type QualifiedHostsResult = {
  qualifiedRRHosts: QualifiedHost[];
  allFallbackRRHosts: QualifiedHost[];
  fixedHosts: QualifiedHost[];
};

type EventTypeHost = {
  isFixed: boolean;
  user: QualifiedHost["user"];
  groupId?: string | null;
};

export type FindQualifiedHostsInput = {
  eventType: {
    teamId?: number | null;
    schedulingType?: string | null;
    hosts?: EventTypeHost[];
    users?: QualifiedHost["user"][];
  };
  contactOwnerEmail?: string | null;
  routedTeamMemberIds?: number[] | null;
  rescheduleUid?: string | null;
  rrHostSubsetIds?: number[];
};

const emptyResult = (): QualifiedHostsResult => ({
  qualifiedRRHosts: [],
  allFallbackRRHosts: [],
  fixedHosts: [],
});

export class QualifiedHostsService {
  async findQualifiedHostsWithDelegationCredentials(
    input: FindQualifiedHostsInput
  ): Promise<QualifiedHostsResult> {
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

  private splitHosts({
    hosts,
    isRoundRobin,
    contactOwnerEmail,
    routedTeamMemberIds,
  }: {
    hosts: EventTypeHost[];
    isRoundRobin: boolean;
    contactOwnerEmail?: string | null;
    routedTeamMemberIds: number[];
  }): QualifiedHostsResult {
    const fixedHosts: QualifiedHost[] = [];
    const allRRHosts: QualifiedHost[] = [];

    for (const host of hosts) {
      const qualifiedHost: QualifiedHost = {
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
