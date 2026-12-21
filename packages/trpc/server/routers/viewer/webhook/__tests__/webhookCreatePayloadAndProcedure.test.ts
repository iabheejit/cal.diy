import { TeamPermissionService } from "@calcom/features/teams/services/TeamPermissionService";
import { MembershipRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";

const TEAM = 10;
const OWNER_USER = 1;
const ADMIN = 2;
const MEMBER = 3;
const PENDING_ADMIN = 4;
const OUTSIDER = 5;

const memberships = [
  { userId: ADMIN, teamId: TEAM, role: MembershipRole.ADMIN, accepted: true },
  { userId: MEMBER, teamId: TEAM, role: MembershipRole.MEMBER, accepted: true },
  { userId: PENDING_ADMIN, teamId: TEAM, role: MembershipRole.ADMIN, accepted: false },
];

const realService = new TeamPermissionService({
  membershipRepository: {
    findAcceptedRoleByUserIdAndTeamId: async ({ userId, teamId }) =>
      memberships.find((m) => m.accepted && m.userId === userId && m.teamId === teamId)?.role ?? null,
    findAcceptedTeamRolesByUserId: async ({ userId }) =>
      memberships
        .filter((m) => m.accepted && m.userId === userId)
        .map(({ teamId, role }) => ({ teamId, role })),
  },
});

const mocks = vi.hoisted(() => ({
  webhookCreate: vi.fn(),
  webhookFindUnique: vi.fn(),
  eventTypeFindUnique: vi.fn(),
  eventTypeFindFirst: vi.fn(),
}));

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({
  getTeamPermissionService: () => realService,
}));
vi.mock("@calcom/prisma", () => ({
  prisma: {
    webhook: { create: mocks.webhookCreate, findUnique: mocks.webhookFindUnique },
    eventType: { findUnique: mocks.eventTypeFindUnique, findFirst: mocks.eventTypeFindFirst },
  },
}));
vi.mock("@calcom/features/webhooks/lib/scheduleTrigger", () => ({
  updateTriggerForExistingBookings: vi.fn(),
}));
vi.mock("../../../../procedures/authedProcedure", async () => {
  const { initTRPC } = await import("@trpc/server");
  const t = initTRPC.context<{ user: { id: number } }>().create();
  return { default: t.procedure };
});

import { createHandler } from "../create.handler";
import { createWebhookProcedure } from "../util";

const ctxFor = (id: number) => ({ user: { id, role: "USER" } }) as Parameters<typeof createHandler>[0]["ctx"];

const baseCreate = {
  subscriberUrl: "https://example.com/hook",
  eventTriggers: [] as never[],
  active: true,
  payloadTemplate: null,
};

describe("webhook create payload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.webhookCreate.mockResolvedValue({ id: "w", eventTriggers: [] });
  });

  it("connects the user only for a personal webhook", async () => {
    await createHandler({ ctx: ctxFor(MEMBER), input: baseCreate });
    const { data } = mocks.webhookCreate.mock.calls[0][0];
    expect(data).toMatchObject({ user: { connect: { id: MEMBER } } });
    expect(data).not.toHaveProperty("teamId");
  });

  it("uses scalar-only ownership for a team webhook, with no user connect", async () => {
    await createHandler({ ctx: ctxFor(ADMIN), input: { ...baseCreate, teamId: TEAM } });
    const { data } = mocks.webhookCreate.mock.calls[0][0];
    expect(data.teamId).toBe(TEAM);
    expect(data).not.toHaveProperty("user");
  });

  it("uses scalar-only ownership for a team event type webhook", async () => {
    mocks.eventTypeFindUnique.mockResolvedValue({ teamId: TEAM });
    mocks.eventTypeFindFirst.mockResolvedValue(null);
    await createHandler({ ctx: ctxFor(ADMIN), input: { ...baseCreate, teamId: TEAM, eventTypeId: 77 } });
    const { data } = mocks.webhookCreate.mock.calls[0][0];
    expect(data).toMatchObject({ teamId: TEAM, eventTypeId: 77 });
    expect(data).not.toHaveProperty("user");
  });
});

describe("createWebhookProcedure on a team event type", () => {
  const run = async (userId: number, input: Record<string, unknown>) => {
    const { initTRPC } = await import("@trpc/server");
    const t = initTRPC.context<{ user: { id: number } }>().create();
    const router = t.router({
      probe: createWebhookProcedure().query(() => "ok"),
    });
    return router.createCaller({ user: { id: userId } }).probe(input as never);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.eventTypeFindUnique.mockResolvedValue({ id: 77, userId: null, teamId: TEAM });
  });

  it.each([
    ["ADMIN", ADMIN],
  ])("allows a team %s to manage webhooks on the team event type", async (_label, userId) => {
    await expect(run(userId, { eventTypeId: 77 })).resolves.toBe("ok");
  });

  it.each([
    ["MEMBER", MEMBER],
    ["outsider", OUTSIDER],
    ["pending ADMIN", PENDING_ADMIN],
  ])("forbids a %s", async (_label, userId) => {
    await expect(run(userId, { eventTypeId: 77 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("applies the same team check when resolving an existing webhook", async () => {
    mocks.webhookFindUnique.mockResolvedValue({ id: "w1", userId: null, eventTypeId: 77 });
    await expect(run(ADMIN, { id: "w1" })).resolves.toBe("ok");
    await expect(run(MEMBER, { id: "w1" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("keeps personal event types scoped to their owner", async () => {
    mocks.eventTypeFindUnique.mockResolvedValue({ id: 78, userId: OWNER_USER, teamId: null });
    await expect(run(OWNER_USER, { eventTypeId: 78 })).resolves.toBe("ok");
    await expect(run(ADMIN, { eventTypeId: 78 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
