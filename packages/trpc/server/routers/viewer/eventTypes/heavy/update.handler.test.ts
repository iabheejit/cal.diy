import { Prisma } from "@calcom/prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateHandler } from "./update.handler";

const { listAcceptedTeamMemberIds } = vi.hoisted(() => ({
  listAcceptedTeamMemberIds: vi.fn(),
}));

vi.mock("@calcom/features/membership/repositories/MembershipRepository", () => ({
  MembershipRepository: class {
    listAcceptedTeamMemberIds = listAcceptedTeamMemberIds;
    hasMembership = vi.fn().mockResolvedValue(true);
  },
}));

vi.mock("@calcom/features/hashedLink/lib/repository/HashedLinkRepository", () => ({
  HashedLinkRepository: { create: () => ({ findLinksByEventTypeId: vi.fn().mockResolvedValue([]) }) },
}));

vi.mock("@calcom/features/hashedLink/lib/service/HashedLinkService", () => ({
  HashedLinkService: class {
    handleMultiplePrivateLinks = vi.fn().mockResolvedValue(undefined);
  },
}));

type ExistingHost = {
  userId: number;
  isFixed: boolean;
  priority: number | null;
  weight: number | null;
  scheduleId: number | null;
  groupId: string | null;
};

type Existing = {
  schedulingType: string | null;
  teamId: number | null;
  teamParentId?: number | null;
  assignAllTeamMembers?: boolean;
  hosts?: ExistingHost[];
};

function buildCtx(existing: Existing) {
  const findUniqueOrThrow = vi.fn().mockResolvedValue({
    title: "t",
    locations: [],
    hosts: existing.hosts ?? [],
    hostGroups: [],
    children: [],
    fieldTranslations: [],
    schedulingType: existing.schedulingType,
    assignAllTeamMembers: existing.assignAllTeamMembers ?? false,
    team: existing.teamId
      ? { id: existing.teamId, parentId: existing.teamParentId ?? null, members: [] }
      : null,
  });
  const update = vi.fn().mockResolvedValue({ id: 5, slug: "s", schedulingType: existing.schedulingType });
  return {
    findUniqueOrThrow,
    update,
    ctx: {
      user: { id: 1, organizationId: null, profile: { organizationId: null } },
      prisma: {
        eventType: { findUniqueOrThrow, update },
        hostGroup: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      },
    },
  };
}

describe("update.handler team scheduling type validation", () => {
  const call = (existing: Existing, input: Record<string, unknown>) => {
    const { ctx } = buildCtx(existing);
    return updateHandler({ ctx, input: { id: 5, ...input } } as unknown as Parameters<
      typeof updateHandler
    >[0]);
  };

  it.each([
    ["MANAGED from input", { schedulingType: null }, { schedulingType: "MANAGED" }],
    ["null from input", { schedulingType: "ROUND_ROBIN" }, { schedulingType: null }],
    ["MANAGED existing with hosts change", { schedulingType: "MANAGED" }, { hosts: [] }],
    ["null existing with hosts change", { schedulingType: null }, { hosts: [{ userId: 1 }] }],
  ])("rejects team events with %s", async (_name, existing, input) => {
    await expect(call({ teamId: 3, ...existing }, input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "team_event_type_requires_rr_or_collective",
    });
  });
});

describe("update.handler host persistence", () => {
  const run = async (existing: Existing, input: Record<string, unknown>) => {
    const { ctx, update } = buildCtx(existing);
    await updateHandler({ ctx, input: { id: 5, ...input } } as unknown as Parameters<
      typeof updateHandler
    >[0]);
    const data = update.mock.calls[0]?.[0]?.data;
    return data;
  };

  const storedHost = (userId: number, isFixed: boolean): ExistingHost => ({
    userId,
    isFixed,
    priority: 3,
    weight: 50,
    scheduleId: 9,
    groupId: null,
  });

  beforeEach(() => {
    listAcceptedTeamMemberIds.mockReset();
    listAcceptedTeamMemberIds.mockResolvedValue([1, 2, 3]);
  });

  it("forces isFixed from the existing collective type when the input has no schedulingType", async () => {
    const data = await run(
      { teamId: 3, schedulingType: "COLLECTIVE" },
      { hosts: [{ userId: 1, isFixed: false }] }
    );

    expect(data.hosts.create[0]).toMatchObject({ userId: 1, isFixed: true });
  });

  it("expands to every accepted member when assignAll is stored and hosts are omitted", async () => {
    const data = await run({ teamId: 3, schedulingType: "ROUND_ROBIN", assignAllTeamMembers: true }, {});

    expect(data.hosts.create.map((host: { userId: number }) => host.userId)).toEqual([1, 2, 3]);
  });

  it("does not sync hosts for a MANAGED parent that stores assignAllTeamMembers", async () => {
    const data = await run(
      { teamId: 3, schedulingType: "MANAGED", assignAllTeamMembers: true },
      { title: "renamed" }
    );

    expect(data.hosts).toBeUndefined();
    expect(listAcceptedTeamMemberIds).not.toHaveBeenCalled();
  });

  it("makes every stored host fixed when switching to collective without sending hosts", async () => {
    const data = await run(
      {
        teamId: 3,
        schedulingType: "ROUND_ROBIN",
        hosts: [storedHost(1, false), storedHost(2, false)],
      },
      { schedulingType: "COLLECTIVE" }
    );

    expect(data.hosts.deleteMany.OR).toEqual([]);
    expect(data.hosts.create).toEqual([]);
    expect(data.hosts.update).toHaveLength(2);
    expect(data.hosts.update[0].data).toMatchObject({
      isFixed: true,
      priority: 3,
      weight: 50,
      scheduleId: 9,
    });
    expect(data.hosts.update[1].data.isFixed).toBe(true);
  });

  it("makes every stored host non-fixed when switching from collective without sending hosts", async () => {
    const data = await run(
      {
        teamId: 3,
        schedulingType: "COLLECTIVE",
        hosts: [storedHost(1, true), storedHost(2, true)],
      },
      { schedulingType: "ROUND_ROBIN" }
    );

    expect(data.hosts.deleteMany.OR).toEqual([]);
    expect(data.hosts.create).toEqual([]);
    expect(data.hosts.update).toHaveLength(2);
    expect(data.hosts.update.every((u: { data: { isFixed: boolean } }) => u.data.isFixed === false)).toBe(
      true
    );
  });

  it.each([
    ["ROUND_ROBIN", "COLLECTIVE"],
    ["COLLECTIVE", "ROUND_ROBIN"],
  ])("drops stored hosts that left the team when switching %s to %s without hosts", async (from, to) => {
    const data = await run(
      {
        teamId: 3,
        schedulingType: from,
        hosts: [storedHost(1, from === "COLLECTIVE"), storedHost(99, from === "COLLECTIVE")],
      },
      { schedulingType: to }
    );

    expect(data.hosts.deleteMany.OR).toEqual([{ userId: 99, eventTypeId: 5 }]);
    expect(data.hosts.update).toHaveLength(1);
    expect(data.hosts.update[0].where.userId_eventTypeId.userId).toBe(1);
  });

  it("rejects a host who is not an accepted team member even when the team has an org parent", async () => {
    await expect(
      run({ teamId: 3, teamParentId: 8, schedulingType: "ROUND_ROBIN" }, { hosts: [{ userId: 99 }] })
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: "host_not_team_member" });
  });

  it("dedupes duplicate host userIds instead of failing", async () => {
    const data = await run(
      { teamId: 3, schedulingType: "ROUND_ROBIN" },
      {
        hosts: [
          { userId: 1, priority: 1 },
          { userId: 1, priority: 3 },
        ],
      }
    );

    expect(data.hosts.create).toHaveLength(1);
    expect(data.hosts.create[0].priority).toBe(3);
  });
});

describe("update.handler ownership immutability", () => {
  beforeEach(() => {
    listAcceptedTeamMemberIds.mockReset();
    listAcceptedTeamMemberIds.mockResolvedValue([1, 2, 3]);
  });

  const attempt = (existing: Existing, input: Record<string, unknown>) => {
    const { ctx, update } = buildCtx(existing);
    const promise = updateHandler({ ctx, input: { id: 5, ...input } } as unknown as Parameters<
      typeof updateHandler
    >[0]);
    return { promise, update };
  };

  it("rejects moving a personal event type into a team", async () => {
    const { promise, update } = attempt(
      { teamId: null, schedulingType: null },
      { teamId: 7, schedulingType: "ROUND_ROBIN", hosts: [{ userId: 1 }] }
    );

    await expect(promise).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "event_type_owner_cannot_change",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects setting a teamId on a personal event type when nothing else changes", async () => {
    const { promise, update } = attempt({ teamId: null, schedulingType: null }, { teamId: 7 });

    await expect(promise).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "event_type_owner_cannot_change",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects moving a team event type to a different team", async () => {
    const { promise, update } = attempt({ teamId: 3, schedulingType: "ROUND_ROBIN" }, { teamId: 7 });

    await expect(promise).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "event_type_owner_cannot_change",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("never writes ownership fields and validates hosts against the stored team", async () => {
    const { promise, update } = attempt(
      { teamId: 3, schedulingType: "ROUND_ROBIN" },
      { teamId: 3, userId: 42, profileId: 9, parentId: 11, hosts: [{ userId: 1 }] }
    );
    await promise;

    const data = update.mock.calls[0][0].data;
    for (const key of [
      "teamId",
      "userId",
      "profileId",
      "parentId",
      "team",
      "owner",
      "parent",
      "profile",
      "scheduleId",
      "instantMeetingScheduleId",
    ]) {
      expect(data).not.toHaveProperty(key);
    }
    expect(listAcceptedTeamMemberIds).toHaveBeenCalledWith({ teamId: 3 });
  });
});

describe("update.handler host resource ownership", () => {
  const buildOwnershipCtx = ({
    schedules = [],
    credentials = [],
    ownedScheduleIds = [],
  }: {
    schedules?: { id: number; userId: number }[];
    credentials?: { id: number; userId: number }[];
    ownedScheduleIds?: number[];
  }) => {
    const base = buildCtx({ teamId: 3, schedulingType: "ROUND_ROBIN" });
    const scheduleFindMany = vi.fn().mockResolvedValue(schedules);
    const scheduleFindFirst = vi
      .fn()
      .mockImplementation(async ({ where }: { where: { id: number; userId: number } }) =>
        where.userId === 1 && ownedScheduleIds.includes(where.id) ? { id: where.id } : null
      );
    const credentialFindMany = vi.fn().mockResolvedValue(credentials);
    Object.assign(base.ctx.prisma, {
      schedule: { findMany: scheduleFindMany, findFirst: scheduleFindFirst },
      credential: { findMany: credentialFindMany },
    });
    return { ...base, scheduleFindMany, credentialFindMany, scheduleFindFirst };
  };

  beforeEach(() => {
    listAcceptedTeamMemberIds.mockReset();
    listAcceptedTeamMemberIds.mockResolvedValue([1, 2, 3]);
  });

  it("rejects a host schedule that belongs to another user", async () => {
    const { ctx, update } = buildOwnershipCtx({ schedules: [] });

    await expect(
      updateHandler({
        ctx,
        input: { id: 5, hosts: [{ userId: 2, scheduleId: 9 }] },
      } as unknown as Parameters<typeof updateHandler>[0])
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(update).not.toHaveBeenCalled();
  });

  it("accepts a host schedule owned by that host", async () => {
    const { ctx, update, scheduleFindMany } = buildOwnershipCtx({ schedules: [{ id: 9, userId: 2 }] });

    await updateHandler({
      ctx,
      input: { id: 5, hosts: [{ userId: 2, scheduleId: 9 }] },
    } as unknown as Parameters<typeof updateHandler>[0]);

    expect(scheduleFindMany).toHaveBeenCalledWith({
      where: { OR: [{ id: 9, userId: 2 }] },
      select: { id: true, userId: true },
    });
    expect(update).toHaveBeenCalled();
  });

  it("rejects a host conferencing credential that is not the host's own", async () => {
    const { ctx, update } = buildOwnershipCtx({ credentials: [{ id: 77, userId: 99 }] });

    await expect(
      updateHandler({
        ctx,
        input: { id: 5, hosts: [{ userId: 2, location: { type: "integrations:zoom", credentialId: 77 } }] },
      } as unknown as Parameters<typeof updateHandler>[0])
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects an instant meeting schedule the caller does not own", async () => {
    const { ctx, update } = buildOwnershipCtx({});

    await expect(
      updateHandler({
        ctx,
        input: { id: 5, instantMeetingSchedule: 4 },
      } as unknown as Parameters<typeof updateHandler>[0])
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(update).not.toHaveBeenCalled();
  });

  it("accepts an instant meeting schedule the caller owns", async () => {
    const { ctx, update } = buildOwnershipCtx({ ownedScheduleIds: [4] });

    await updateHandler({
      ctx,
      input: { id: 5, instantMeetingSchedule: 4 },
    } as unknown as Parameters<typeof updateHandler>[0]);

    expect(update.mock.calls[0][0].data.instantMeetingSchedule).toEqual({ connect: { id: 4 } });
  });

  it.each([
    ["schedule", { schedule: 12 }],
    ["scheduleId", { scheduleId: 12 }],
    ["instantMeetingSchedule", { instantMeetingSchedule: 12 }],
    ["instantMeetingScheduleId", { instantMeetingScheduleId: 12 }],
  ])("rejects %s that the caller does not own and writes nothing", async (_name, input) => {
    const { ctx, update } = buildOwnershipCtx({ ownedScheduleIds: [4] });

    await expect(
      updateHandler({ ctx, input: { id: 5, ...input } } as unknown as Parameters<typeof updateHandler>[0])
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(update).not.toHaveBeenCalled();
  });

  it("connects an owned raw scheduleId and never forwards the scalar", async () => {
    const { ctx, update } = buildOwnershipCtx({ ownedScheduleIds: [4] });

    await updateHandler({
      ctx,
      input: { id: 5, scheduleId: 4 },
    } as unknown as Parameters<typeof updateHandler>[0]);

    const data = update.mock.calls[0][0].data;
    expect(data.schedule).toEqual({ connect: { id: 4 } });
    expect(data).not.toHaveProperty("scheduleId");
  });

  it("connects an owned raw instantMeetingScheduleId and never forwards the scalar", async () => {
    const { ctx, update } = buildOwnershipCtx({ ownedScheduleIds: [4] });

    await updateHandler({
      ctx,
      input: { id: 5, instantMeetingScheduleId: 4 },
    } as unknown as Parameters<typeof updateHandler>[0]);

    const data = update.mock.calls[0][0].data;
    expect(data.instantMeetingSchedule).toEqual({ connect: { id: 4 } });
    expect(data).not.toHaveProperty("instantMeetingScheduleId");
  });

  it.each([
    ["owned schedule + foreign scheduleId", { schedule: 4, scheduleId: 12 }],
    ["foreign schedule + owned scheduleId", { schedule: 12, scheduleId: 4 }],
    [
      "owned instantMeetingSchedule + foreign scalar",
      { instantMeetingSchedule: 4, instantMeetingScheduleId: 12 },
    ],
  ])("rejects a mixed pair (%s) because every spelling is checked", async (_name, input) => {
    const { ctx, update } = buildOwnershipCtx({ ownedScheduleIds: [4] });

    await expect(
      updateHandler({ ctx, input: { id: 5, ...input } } as unknown as Parameters<typeof updateHandler>[0])
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(update).not.toHaveBeenCalled();
  });

  it("disconnects only the event schedule for scheduleId: null", async () => {
    const { ctx, update } = buildOwnershipCtx({});

    await updateHandler({
      ctx,
      input: { id: 5, scheduleId: null },
    } as unknown as Parameters<typeof updateHandler>[0]);

    const data = update.mock.calls[0][0].data;
    expect(data.schedule).toEqual({ disconnect: true });
    expect(data).not.toHaveProperty("instantMeetingSchedule");
  });

  it("disconnects the instant meeting schedule for instantMeetingScheduleId: null", async () => {
    const { ctx, update } = buildOwnershipCtx({});

    await updateHandler({
      ctx,
      input: { id: 5, instantMeetingScheduleId: null },
    } as unknown as Parameters<typeof updateHandler>[0]);

    expect(update.mock.calls[0][0].data.instantMeetingSchedule).toEqual({ disconnect: true });
  });

  it("connects an owned relation-path schedule", async () => {
    const { ctx, update } = buildOwnershipCtx({ ownedScheduleIds: [12] });

    await updateHandler({
      ctx,
      input: { id: 5, schedule: 12 },
    } as unknown as Parameters<typeof updateHandler>[0]);

    expect(update.mock.calls[0][0].data.schedule).toEqual({ connect: { id: 12 } });
  });
});

describe("update.handler Google Meet destination calendar", () => {
  const meet = { type: "integrations:google:meet" };

  const save = async (
    input: Record<string, unknown>,
    stored: {
      locations?: unknown[];
      eventCalendar?: string;
      userCalendar?: string;
      teamId?: number;
      fromApi?: boolean;
    } = {}
  ) => {
    const base = buildCtx({
      teamId: stored.teamId ?? null,
      schedulingType: stored.teamId ? "ROUND_ROBIN" : null,
    });
    const row = await base.findUniqueOrThrow();
    base.findUniqueOrThrow.mockResolvedValue({
      ...row,
      locations: stored.locations ?? [],
      destinationCalendar: stored.eventCalendar ? { integration: stored.eventCalendar } : null,
    });
    Object.assign(base.ctx.prisma, {
      destinationCalendar: {
        findFirst: vi
          .fn()
          .mockResolvedValue(stored.userCalendar ? { integration: stored.userCalendar } : null),
      },
    });
    const result = updateHandler({
      ctx: base.ctx,
      input: { id: 5, ...input },
      requireGoogleCalendarForMeet: !stored.fromApi,
    } as unknown as Parameters<typeof updateHandler>[0]);
    return { result, update: base.update };
  };

  it.each([
    ["the user's calendar is Zoho", { userCalendar: "zoho_calendar" }],
    ["the event calendar is Zoho", { eventCalendar: "zoho_calendar", userCalendar: "google_calendar" }],
    ["there is no destination calendar", {}],
  ])("rejects adding Meet when %s", async (_name, stored) => {
    const { result, update } = await save({ locations: [meet] }, stored);

    await expect(result).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "event_type_requires_google_calendar_error",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    ["the user's calendar is Google", { userCalendar: "google_calendar" }],
    ["the event calendar is Google", { eventCalendar: "google_calendar", userCalendar: "zoho_calendar" }],
    ["the event type already had Meet", { locations: [meet], userCalendar: "zoho_calendar" }],
    ["it is a team event type", { teamId: 3, userCalendar: "zoho_calendar" }],
    ["the request comes from API v2", { fromApi: true, userCalendar: "zoho_calendar" }],
  ])("accepts Meet when %s", async (_name, stored) => {
    const { result, update } = await save({ locations: [meet] }, stored);

    await result;
    expect(update).toHaveBeenCalled();
  });

  it("accepts an unrelated edit to an event type with Meet", async () => {
    const { result, update } = await save(
      { title: "renamed" },
      { locations: [meet], userCalendar: "zoho_calendar" }
    );

    await result;
    expect(update).toHaveBeenCalled();
  });
});

describe("update.handler", () => {
  describe("bookingFields null to Prisma.DbNull transformation", () => {
    function transformBookingFields(
      bookingFields: null | undefined | Prisma.InputJsonValue
    ): typeof Prisma.DbNull | Prisma.InputJsonValue | undefined {
      return bookingFields === null ? Prisma.DbNull : (bookingFields as Prisma.InputJsonValue | undefined);
    }

    it("should convert null to Prisma.DbNull", () => {
      const result = transformBookingFields(null);
      expect(result).toBe(Prisma.DbNull);
    });

    it("should pass through undefined as-is", () => {
      const result = transformBookingFields(undefined);
      expect(result).toBeUndefined();
    });

    it("should pass through an array of booking fields as-is", () => {
      const bookingFieldsArray = [
        {
          name: "email",
          type: "email",
          label: "Email",
          required: true,
          hidden: false,
        },
        {
          name: "name",
          type: "name",
          label: "Name",
          required: true,
          hidden: false,
        },
      ];

      const result = transformBookingFields(bookingFieldsArray);
      expect(result).toEqual(bookingFieldsArray);
    });

    it("should pass through an empty array as-is", () => {
      const result = transformBookingFields([]);
      expect(result).toEqual([]);
    });

    it("should distinguish between null and empty array", () => {
      const nullResult = transformBookingFields(null);
      const emptyArrayResult = transformBookingFields([]);

      expect(nullResult).toBe(Prisma.DbNull);
      expect(emptyArrayResult).toEqual([]);
      expect(nullResult).not.toEqual(emptyArrayResult);
    });
  });
});
