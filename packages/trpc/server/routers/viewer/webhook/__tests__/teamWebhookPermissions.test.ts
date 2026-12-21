import { TeamPermissionService } from "@calcom/features/teams/services/TeamPermissionService";
import { MembershipRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";

const TEAM = 10;
const OTHER_TEAM = 11;
const OWNER = 1;
const ADMIN = 2;
const MEMBER = 3;
const PENDING_ADMIN = 4;
const OUTSIDER = 5;

const memberships = [
  { userId: OWNER, teamId: TEAM, role: MembershipRole.OWNER, accepted: true },
  { userId: ADMIN, teamId: TEAM, role: MembershipRole.ADMIN, accepted: true },
  { userId: MEMBER, teamId: TEAM, role: MembershipRole.MEMBER, accepted: true },
  { userId: PENDING_ADMIN, teamId: TEAM, role: MembershipRole.ADMIN, accepted: false },
  { userId: OUTSIDER, teamId: OTHER_TEAM, role: MembershipRole.OWNER, accepted: true },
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
  webhookUpdate: vi.fn(),
  webhookDelete: vi.fn(),
  webhookFindUnique: vi.fn(),
  webhookFindFirst: vi.fn(),
  eventTypeFindUnique: vi.fn(),
  eventTypeFindFirst: vi.fn(),
  findByWebhookId: vi.fn(),
}));

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({
  getTeamPermissionService: () => realService,
}));
vi.mock("@calcom/prisma", () => ({
  prisma: {
    webhook: {
      create: mocks.webhookCreate,
      update: mocks.webhookUpdate,
      delete: mocks.webhookDelete,
      findUnique: mocks.webhookFindUnique,
      findFirst: mocks.webhookFindFirst,
    },
    eventType: { findUnique: mocks.eventTypeFindUnique, findFirst: mocks.eventTypeFindFirst },
  },
}));
vi.mock("@calcom/features/webhooks/lib/scheduleTrigger", () => ({
  updateTriggerForExistingBookings: vi.fn(),
  deleteWebhookScheduledTriggers: vi.fn(),
  cancelNoShowTasksForBooking: vi.fn(),
}));
vi.mock("@calcom/features/di/webhooks/containers/webhook", () => ({
  getWebhookFeature: () => ({ repository: { findByWebhookId: mocks.findByWebhookId } }),
}));

import { createHandler } from "../create.handler";
import { deleteHandler } from "../delete.handler";
import { editHandler } from "../edit.handler";
import { getHandler } from "../get.handler";

const ctxFor = (id: number) => ({ user: { id, role: "USER" } }) as Parameters<typeof createHandler>[0]["ctx"];

const baseCreate = {
  subscriberUrl: "https://example.com/hook",
  eventTriggers: [] as never[],
  active: true,
  payloadTemplate: null,
};

describe("webhook create on a team", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.webhookCreate.mockResolvedValue({ id: "w", eventTriggers: [] });
  });

  it("forbids an outsider attaching a webhook to a foreign team via their own personal event type", async () => {
    await expect(
      createHandler({ ctx: ctxFor(OUTSIDER), input: { ...baseCreate, teamId: TEAM, eventTypeId: 77 } })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.webhookCreate).not.toHaveBeenCalled();
  });

  it.each([
    ["MEMBER", MEMBER],
    ["pending ADMIN", PENDING_ADMIN],
  ])("forbids a %s from creating a team webhook", async (_label, userId) => {
    await expect(
      createHandler({ ctx: ctxFor(userId), input: { ...baseCreate, teamId: TEAM } })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.webhookCreate).not.toHaveBeenCalled();
  });

  it("allows an ADMIN to create a team webhook", async () => {
    await createHandler({ ctx: ctxFor(ADMIN), input: { ...baseCreate, teamId: TEAM } });
    expect(mocks.webhookCreate).toHaveBeenCalledTimes(1);
  });

  it("rejects a team webhook pointing at an event type of another team, even for an ADMIN", async () => {
    mocks.eventTypeFindUnique.mockResolvedValue({ teamId: null });
    await expect(
      createHandler({ ctx: ctxFor(ADMIN), input: { ...baseCreate, teamId: TEAM, eventTypeId: 77 } })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.webhookCreate).not.toHaveBeenCalled();
  });

  it("allows an ADMIN to attach a webhook to an event type of their own team", async () => {
    mocks.eventTypeFindUnique.mockResolvedValue({ teamId: TEAM });
    mocks.eventTypeFindFirst.mockResolvedValue(null);
    await createHandler({ ctx: ctxFor(ADMIN), input: { ...baseCreate, teamId: TEAM, eventTypeId: 77 } });
    expect(mocks.webhookCreate).toHaveBeenCalledTimes(1);
  });
});

describe("webhook edit on a team webhook", () => {
  const teamWebhook = {
    id: "tw",
    teamId: TEAM,
    userId: null,
    eventTypeId: null,
    platform: false,
    active: true,
    subscriberUrl: "https://example.com/hook",
    eventTriggers: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.webhookFindUnique.mockResolvedValue(teamWebhook);
    mocks.webhookUpdate.mockResolvedValue({ ...teamWebhook, eventTriggers: [] });
  });

  it.each([
    ["MEMBER", MEMBER],
    ["outsider", OUTSIDER],
    ["pending ADMIN", PENDING_ADMIN],
  ])("forbids a %s", async (_label, userId) => {
    await expect(
      editHandler({
        ctx: ctxFor(userId),
        input: { id: "tw", payloadTemplate: null, subscriberUrl: "https://evil.example.com/x" },
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.webhookUpdate).not.toHaveBeenCalled();
  });

  it("allows an ADMIN", async () => {
    await editHandler({ ctx: ctxFor(ADMIN), input: { id: "tw", payloadTemplate: null, active: true } });
    expect(mocks.webhookUpdate).toHaveBeenCalledTimes(1);
  });

  it("forbids switching the webhook to another team, even for an ADMIN of the source team", async () => {
    await expect(
      editHandler({ ctx: ctxFor(ADMIN), input: { id: "tw", payloadTemplate: null, teamId: OTHER_TEAM } })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.webhookUpdate).not.toHaveBeenCalled();
  });

  it("forbids attaching a personal webhook to a team", async () => {
    mocks.webhookFindUnique.mockResolvedValue({ ...teamWebhook, teamId: null, userId: ADMIN });
    await expect(
      editHandler({ ctx: ctxFor(ADMIN), input: { id: "tw", payloadTemplate: null, teamId: TEAM } })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.webhookUpdate).not.toHaveBeenCalled();
  });
});

describe("webhook delete on a team webhook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.webhookFindUnique.mockResolvedValue({ teamId: TEAM });
    mocks.webhookFindFirst.mockResolvedValue({ id: "tw", eventTriggers: [] });
  });

  it.each([
    ["MEMBER", MEMBER],
    ["outsider", OUTSIDER],
  ])("forbids a %s, even when they pass a team id they belong to", async (_label, userId) => {
    await expect(
      deleteHandler({
        ctx: ctxFor(userId),
        input: { id: "tw", teamId: userId === OUTSIDER ? OTHER_TEAM : TEAM },
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.webhookDelete).not.toHaveBeenCalled();
  });

  it("allows an ADMIN to delete it", async () => {
    await deleteHandler({ ctx: ctxFor(ADMIN), input: { id: "tw" } });
    expect(mocks.webhookDelete).toHaveBeenCalledWith({ where: { id: "tw" } });
  });

  it("keeps personal webhooks scoped to their owner", async () => {
    mocks.webhookFindUnique.mockResolvedValue({ teamId: null });
    await deleteHandler({ ctx: ctxFor(MEMBER), input: { id: "pw" } });
    expect(mocks.webhookFindFirst).toHaveBeenCalledWith({
      where: { AND: [{ id: "pw" }, { userId: MEMBER }] },
    });
  });
});

describe("webhook get on a team webhook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findByWebhookId.mockResolvedValue({ id: "tw", teamId: TEAM, secret: "s3cret" });
  });

  it.each([
    ["MEMBER", MEMBER],
    ["outsider", OUTSIDER],
  ])("forbids a %s from reading the secret", async (_label, userId) => {
    await expect(getHandler({ ctx: ctxFor(userId), input: { id: "tw" } })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("returns the webhook to an OWNER", async () => {
    await expect(getHandler({ ctx: ctxFor(OWNER), input: { id: "tw" } })).resolves.toMatchObject({
      secret: "s3cret",
    });
  });
});
