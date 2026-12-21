import type { ITeamPermissionServiceDeps } from "@calcom/features/teams/services/TeamPermissionService";
import type { PrismaClient } from "@calcom/prisma";
import { MembershipRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPublicEvent } from "./getPublicEvent";

const TEAM_ID = 10;
const OTHER_TEAM_ID = 99;

const mocks = vi.hoisted(() => ({
  memberships: new Map<string, { role: string; accepted: boolean }>(),
  membershipLookups: [] as { userId: number; teamId: number }[],
}));

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", async () => {
  const { TeamPermissionService } = await import("@calcom/features/teams/services/TeamPermissionService");
  const membershipRepository: ITeamPermissionServiceDeps["membershipRepository"] = {
    findAcceptedRoleByUserIdAndTeamId: async ({ userId, teamId }) => {
      mocks.membershipLookups.push({ userId, teamId });
      const row = mocks.memberships.get(`${userId}:${teamId}`);
      return row?.accepted ? (row.role as MembershipRole) : null;
    },
    findAcceptedTeamRolesByUserId: async () => [],
  };
  return { getTeamPermissionService: () => new TeamPermissionService({ membershipRepository }) };
});

vi.mock("@calcom/features/users/repositories/UserRepository", () => ({
  UserRepository: class {
    enrichUsersWithTheirProfiles = async <T>(users: T[]) =>
      users.map((user) => ({ ...user, profile: { id: 1, organizationId: null, organization: null } }));
    enrichUserWithItsProfile = async <T>({ user }: { user: T }) => ({
      ...user,
      profile: { id: 1, organizationId: null, organization: null },
    });
  },
}));

const makeHostUser = (id: number) => ({
  id,
  username: `host${id}`,
  name: `Host ${id}`,
  avatarUrl: null,
  weekStart: "Monday",
  brandColor: null,
  darkBrandColor: null,
  theme: null,
  metadata: {},
  organization: null,
  defaultScheduleId: null,
});

const makeEvent = ({ isPrivate }: { isPrivate: boolean }) => ({
  id: 7,
  title: "Team event",
  description: null,
  slug: "team-event",
  teamId: TEAM_ID,
  metadata: {},
  customInputs: [],
  bookingFields: [],
  locations: [],
  recurringEvent: null,
  isInstantEvent: false,
  instantMeetingParameters: [],
  instantMeetingSchedule: null,
  schedule: { id: 1, timeZone: "UTC" },
  owner: null,
  parent: null,
  length: 30,
  team: {
    parentId: null,
    metadata: {},
    brandColor: null,
    darkBrandColor: null,
    slug: "acme",
    name: "Acme",
    logoUrl: null,
    theme: null,
    hideTeamProfileLink: false,
    parent: null,
    isPrivate,
    organizationSettings: null,
  },
  hosts: [{ user: makeHostUser(21) }, { user: makeHostUser(22) }],
  assignAllTeamMembers: false,
  disableCancelling: false,
  disableRescheduling: false,
  allowReschedulingCancelledBookings: false,
  interfaceLanguage: null,
});

const fetchEvent = (event: ReturnType<typeof makeEvent>, viewerId: number | undefined) => {
  const prisma = {
    eventType: { findFirst: async () => event },
  } as unknown as PrismaClient;
  return getPublicEvent("acme", "team-event", true, null, prisma, false, viewerId, true);
};

describe("getPublicEvent private team masking", () => {
  beforeEach(() => {
    mocks.memberships.clear();
    mocks.membershipLookups.length = 0;
    mocks.memberships.set(`1:${TEAM_ID}`, { role: MembershipRole.MEMBER, accepted: true });
    mocks.memberships.set(`1:${OTHER_TEAM_ID}`, { role: MembershipRole.MEMBER, accepted: true });
  });

  it("returns no users or hosts to a signed-in non-member of a private team", async () => {
    const result = await fetchEvent(makeEvent({ isPrivate: true }), 3);
    expect(result?.users).toEqual([]);
    expect(result?.subsetOfUsers).toEqual([]);
    expect(result?.hosts).toEqual([]);
    expect(result?.subsetOfHosts).toEqual([]);
  });

  it("returns no users or hosts to an anonymous viewer of a private team", async () => {
    const result = await fetchEvent(makeEvent({ isPrivate: true }), undefined);
    expect(result?.users).toEqual([]);
    expect(result?.subsetOfUsers).toEqual([]);
    expect(result?.hosts).toEqual([]);
    expect(result?.subsetOfHosts).toEqual([]);
    expect(mocks.membershipLookups).toEqual([]);
  });

  it("returns no users or hosts to a pending (unaccepted) member of a private team", async () => {
    mocks.memberships.set(`4:${TEAM_ID}`, { role: MembershipRole.ADMIN, accepted: false });
    const result = await fetchEvent(makeEvent({ isPrivate: true }), 4);
    expect(result?.users).toEqual([]);
    expect(result?.hosts).toEqual([]);
    expect(result?.subsetOfHosts).toEqual([]);
  });

  it("returns users and hosts to an accepted member of a private team", async () => {
    const result = await fetchEvent(makeEvent({ isPrivate: true }), 1);
    expect(result?.users?.map((user) => user.username)).toEqual(["host21", "host22"]);
    expect(result?.hosts).toHaveLength(2);
    expect(result?.subsetOfHosts).toHaveLength(2);
  });

  it("checks membership against the event's own team", async () => {
    await fetchEvent(makeEvent({ isPrivate: true }), 1);
    expect(mocks.membershipLookups).toEqual([{ userId: 1, teamId: TEAM_ID }]);
  });

  it("leaves a public team untouched without running the membership check", async () => {
    const result = await fetchEvent(makeEvent({ isPrivate: false }), 3);
    expect(result?.users).toHaveLength(2);
    expect(result?.hosts).toHaveLength(2);
    expect(result?.subsetOfHosts).toHaveLength(2);
    expect(mocks.membershipLookups).toEqual([]);
  });
});
