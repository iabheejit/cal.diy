import type { IEventTypesRepository } from "@calcom/features/eventtypes/eventtypes.repository.interface";
import { TeamPermissionService } from "@calcom/features/teams/services/TeamPermissionService";
import type { PrismaClient } from "@calcom/prisma";
import { MembershipRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WebhookRepository } from "./WebhookRepository";

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({
  getTeamPermissionService: vi.fn(),
}));

const TEAM = 10;
const OWNER = 1;
const ADMIN = 2;
const MEMBER = 3;
const PENDING_ADMIN = 4;

const memberships = [
  { userId: OWNER, teamId: TEAM, role: MembershipRole.OWNER, accepted: true },
  { userId: ADMIN, teamId: TEAM, role: MembershipRole.ADMIN, accepted: true },
  { userId: MEMBER, teamId: TEAM, role: MembershipRole.MEMBER, accepted: true },
  { userId: PENDING_ADMIN, teamId: TEAM, role: MembershipRole.ADMIN, accepted: false },
];

const permissionService = new TeamPermissionService({
  membershipRepository: {
    findAcceptedRoleByUserIdAndTeamId: async ({ userId, teamId }) =>
      memberships.find((m) => m.accepted && m.userId === userId && m.teamId === teamId)?.role ?? null,
    findAcceptedTeamRolesByUserId: async ({ userId }) =>
      memberships
        .filter((m) => m.accepted && m.userId === userId)
        .map(({ teamId, role }) => ({ teamId, role })),
  },
});

const teamWebhook = {
  id: "tw",
  subscriberUrl: "https://example.com/hook",
  payloadTemplate: null,
  appId: null,
  secret: "s3cret",
  active: true,
  eventTriggers: [],
  eventTypeId: null,
  teamId: TEAM,
  userId: null,
  time: null,
  timeUnit: null,
  version: "2021-10-20",
  createdAt: new Date(0),
  platform: false,
  platformOAuthClientId: null,
};

const createRepository = (userId: number) => {
  const acceptedMembership = memberships.find((m) => m.userId === userId && m.accepted);
  const findUnique = vi.fn().mockResolvedValue({
    id: userId,
    username: "u",
    name: "U",
    avatarUrl: null,
    webhooks: [],
    teams: acceptedMembership
      ? [
          {
            role: acceptedMembership.role,
            team: { id: TEAM, name: "Team", slug: "team", logoUrl: null, webhooks: [teamWebhook] },
          },
        ]
      : [],
  });
  const findMany = vi.fn().mockResolvedValue([teamWebhook]);
  const prisma = { user: { findUnique }, webhook: { findMany } } as unknown as PrismaClient;
  const eventTypeRepository = {
    findParentEventTypeId: vi.fn().mockResolvedValue(null),
  } as unknown as IEventTypesRepository;
  return { repository: new WebhookRepository(prisma, eventTypeRepository, permissionService), findMany };
};

describe("WebhookRepository.getFilteredWebhooksForUser", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["OWNER", OWNER],
    ["ADMIN", ADMIN],
  ])("gives a team %s the secret and write access", async (_label, userId) => {
    const { webhookGroups, profiles } = await createRepository(userId).repository.getFilteredWebhooksForUser({
      userId,
    });
    const group = webhookGroups.find((g) => g.teamId === TEAM);
    expect(group?.webhooks[0].secret).toBe("s3cret");
    expect(group?.metadata).toEqual({ canModify: true, canDelete: true });
    expect(profiles.find((p) => p.teamId === TEAM)).toMatchObject({ canModify: true, canDelete: true });
  });

  it("masks the secret and withholds write access from a plain MEMBER", async () => {
    const { webhookGroups } = await createRepository(MEMBER).repository.getFilteredWebhooksForUser({
      userId: MEMBER,
    });
    const group = webhookGroups.find((g) => g.teamId === TEAM);
    expect(group?.webhooks).toHaveLength(1);
    expect(group?.webhooks[0].secret).toBeNull();
    expect(group?.metadata).toEqual({ canModify: false, canDelete: false });
  });

  it("returns no team webhooks to a pending invitee", async () => {
    const { webhookGroups, profiles } = await createRepository(
      PENDING_ADMIN
    ).repository.getFilteredWebhooksForUser({ userId: PENDING_ADMIN });
    expect(webhookGroups.find((g) => g.teamId === TEAM)).toBeUndefined();
    expect(profiles.find((p) => p.teamId === TEAM)).toBeUndefined();
  });
});

describe("WebhookRepository.listWebhooks", () => {
  const teamFilterFor = async (userId: number) => {
    const { repository, findMany } = createRepository(userId);
    await repository.listWebhooks({ userId });
    const where = findMany.mock.calls[0][0].where.AND as Array<{ OR?: unknown[] }>;
    return where.find((clause) => clause.OR)?.OR;
  };

  it.each([
    ["OWNER", OWNER],
    ["ADMIN", ADMIN],
  ])("includes the team's webhooks for an accepted %s", async (_label, userId) => {
    expect(await teamFilterFor(userId)).toContainEqual({ teamId: { in: [TEAM] } });
  });

  it.each([
    ["MEMBER", MEMBER],
    ["pending ADMIN", PENDING_ADMIN],
  ])("leaves the team's webhooks, and their secrets, out for a %s", async (_label, userId) => {
    expect(await teamFilterFor(userId)).toEqual([{ userId }]);
  });
});
