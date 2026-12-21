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
    team: existing.teamId ? { id: existing.teamId, parentId: null, members: [] } : null,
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
    await expect(call({ teamId: 3, ...existing }, input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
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
});

describe("update.handler host resource ownership", () => {
  const buildOwnershipCtx = ({
    schedules = [],
    credentials = [],
    ownsInstantSchedule = false,
  }: {
    schedules?: { id: number; userId: number }[];
    credentials?: { id: number; userId: number }[];
    ownsInstantSchedule?: boolean;
  }) => {
    const base = buildCtx({ teamId: 3, schedulingType: "ROUND_ROBIN" });
    const scheduleFindMany = vi.fn().mockResolvedValue(schedules);
    const scheduleFindFirst = vi.fn().mockResolvedValue(ownsInstantSchedule ? { id: 4 } : null);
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
    const { ctx, update } = buildOwnershipCtx({ ownsInstantSchedule: false });

    await expect(
      updateHandler({
        ctx,
        input: { id: 5, instantMeetingSchedule: 4 },
      } as unknown as Parameters<typeof updateHandler>[0])
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(update).not.toHaveBeenCalled();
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
