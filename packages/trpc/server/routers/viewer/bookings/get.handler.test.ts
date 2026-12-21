import getAllUserBookings from "@calcom/features/bookings/lib/getAllUserBookings";
import { getTeamPermissionService } from "@calcom/features/teams/di/TeamPermissionService.container";
import type { TeamPermissionService } from "@calcom/features/teams/services/TeamPermissionService";
import type { DB } from "@calcom/kysely";
import type { PrismaClient } from "@calcom/prisma";
import { MembershipRole } from "@calcom/prisma/enums";
import type { Kysely } from "kysely";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getBookings, getHandler } from "./get.handler";

vi.mock("@calcom/features/bookings/lib/getAllUserBookings");
vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({
  getTeamPermissionService: vi.fn(),
}));
vi.mock("@calcom/kysely", () => ({
  default: {
    selectFrom: vi.fn(),
    executeQuery: vi.fn(),
  },
}));
vi.mock("@calcom/lib/logger", () => ({
  default: {
    getSubLogger: () => ({
      debug: vi.fn(),
      info: vi.fn(),
      error: vi.fn(),
    }),
  },
}));

describe("getHandler", () => {
  const mockUser = {
    id: 1,
    email: "user@example.com",
    name: "Test User",
    profile: {
      organizationId: null,
    },
  };

  const mockPrisma = {} as unknown as PrismaClient;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should return bookings successfully", async () => {
    const mockBookings = [
      {
        id: 1,
        uid: "booking-1",
        startTime: new Date().toISOString(),
        endTime: new Date().toISOString(),
        rescheduler: null,
        eventType: {
          recurringEvent: null,
          eventTypeColor: null,
          price: 0,
          currency: "usd",
          metadata: {},
        },
      },
    ] as any;

    vi.mocked(getAllUserBookings).mockResolvedValue({
      bookings: mockBookings,
      recurringInfo: [],
      totalCount: 1,
    });

    const result = await getHandler({
      ctx: {
        user: mockUser as any,
        prisma: mockPrisma,
      },
      input: {
        filters: {},
        limit: 10,
        offset: 0,
      },
    });

    expect(result.bookings).toEqual(mockBookings);
    expect(result.totalCount).toBe(1);
    expect(getAllUserBookings).toHaveBeenCalledWith(
      expect.objectContaining({
        ctx: expect.objectContaining({
          user: expect.objectContaining({
            id: mockUser.id,
            email: mockUser.email,
            orgId: null,
          }),
        }),
        filters: {},
        take: 10,
        skip: 0,
        bookingListingByStatus: ["upcoming"],
      })
    );
  });
});

describe("getBookings - team permission scoping", () => {
  const mockUser = {
    id: 1,
    email: "user@example.com",
    orgId: null,
  };

  const mockPrisma = {
    membership: {
      findMany: vi.fn(),
    },
    user: {
      findMany: vi.fn(),
    },
    eventType: {
      findMany: vi.fn(),
    },
    booking: {
      findUnique: vi.fn(),
      groupBy: vi.fn(),
    },
    $queryRaw: vi.fn().mockResolvedValue([]),
  } as unknown as PrismaClient;

  const createMockKysely = () => {
    const mockQueryBuilder = {
      select: vi.fn((arg?: unknown) => {
        if (typeof arg === "function") {
          return mockQueryBuilder;
        }
        return mockQueryBuilder;
      }),
      selectAll: vi.fn(() => mockQueryBuilder),
      where: vi.fn((...args: unknown[]) => {
        const subquery = args[2];
        if (typeof subquery === "function") subquery({ selectFrom: () => mockQueryBuilder });
        return mockQueryBuilder;
      }),
      innerJoin: vi.fn(() => mockQueryBuilder),
      union: vi.fn(() => mockQueryBuilder),
      unionAll: vi.fn(() => mockQueryBuilder),
      distinct: vi.fn(() => mockQueryBuilder),
      as: vi.fn(() => mockQueryBuilder),
      $if: vi.fn(() => mockQueryBuilder),
      orderBy: vi.fn(() => mockQueryBuilder),
      limit: vi.fn(() => mockQueryBuilder),
      offset: vi.fn(() => mockQueryBuilder),
      compile: vi.fn(() => ({ sql: "SELECT * FROM bookings" })),
      executeTakeFirst: vi.fn().mockResolvedValue({ bookingCount: 0 }),
      execute: vi.fn().mockResolvedValue([]),
    };

    return {
      selectFrom: vi.fn(() => mockQueryBuilder),
      executeQuery: vi.fn().mockResolvedValue({ rows: [] }),
      _mockQueryBuilder: mockQueryBuilder,
    } as unknown as Kysely<DB> & { _mockQueryBuilder: typeof mockQueryBuilder };
  };

  let mockKysely: ReturnType<typeof createMockKysely>;

  const getTeamIdsWithPermission = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockKysely = createMockKysely();
    getTeamIdsWithPermission.mockResolvedValue([]);
    vi.mocked(getTeamPermissionService).mockReturnValue({
      getTeamIdsWithPermission,
    } as unknown as TeamPermissionService);
  });

  it("asks the team permission service for booking.read restricted to ADMIN and OWNER, without an orgId", async () => {
    mockPrisma.user.findMany = vi.fn().mockResolvedValue([]);
    mockPrisma.booking.groupBy = vi.fn().mockResolvedValue([]);

    await getBookings({
      user: mockUser,
      prisma: mockPrisma,
      kysely: mockKysely as unknown as Kysely<DB>,
      bookingListingByStatus: ["upcoming"],
      filters: {},
      take: 10,
      skip: 0,
    });

    expect(getTeamIdsWithPermission).toHaveBeenCalledWith({
      userId: 1,
      permission: "booking.read",
      fallbackRoles: [MembershipRole.ADMIN, MembershipRole.OWNER],
    });
  });

  const mockUsers = () => {
    mockPrisma.user.findMany = vi.fn((args: { where?: { teams?: unknown; id?: { in?: number[] } } }) => {
      if (args?.where?.teams)
        return Promise.resolve([{ id: 5 }]) as ReturnType<typeof mockPrisma.user.findMany>;
      const ids = args?.where?.id?.in ?? [];
      return Promise.resolve(ids.map((id) => ({ id, email: `u${id}@example.com` }))) as ReturnType<
        typeof mockPrisma.user.findMany
      >;
    });
    mockPrisma.booking.groupBy = vi.fn().mockResolvedValue([]);
  };

  const run = (userIds: number[]) =>
    getBookings({
      user: mockUser,
      prisma: mockPrisma,
      kysely: mockKysely as unknown as Kysely<DB>,
      bookingListingByStatus: ["upcoming"],
      filters: { userIds },
      take: 10,
      skip: 0,
    });

  it("allows a userIds filter for a member of a team the caller administers", async () => {
    getTeamIdsWithPermission.mockResolvedValue([10]);
    mockUsers();
    await expect(run([5])).resolves.not.toThrow();
  });

  it("rejects a userIds filter for a user outside the teams the caller administers", async () => {
    getTeamIdsWithPermission.mockResolvedValue([10]);
    mockUsers();
    await expect(run([6])).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects a userIds filter for a pending invitee of a team the caller administers", async () => {
    getTeamIdsWithPermission.mockResolvedValue([10]);
    const memberships = [{ userId: 5, teamId: 10, accepted: false }];
    mockPrisma.user.findMany = vi.fn(
      (args: {
        where?: {
          id?: { in?: number[] };
          teams?: { some: { teamId: { in: number[] }; accepted?: boolean } };
        };
      }) => {
        const requestedIds = args?.where?.id?.in;
        if (requestedIds) {
          return Promise.resolve(
            requestedIds.map((id) => ({ id, email: `u${id}@example.com` }))
          ) as ReturnType<typeof mockPrisma.user.findMany>;
        }
        const some = args?.where?.teams?.some;
        const ids = memberships
          .filter(
            (m) =>
              some?.teamId.in.includes(m.teamId) &&
              (some.accepted === undefined || m.accepted === some.accepted)
          )
          .map((m) => ({ id: m.userId }));
        return Promise.resolve(ids) as ReturnType<typeof mockPrisma.user.findMany>;
      }
    );
    mockPrisma.booking.groupBy = vi.fn().mockResolvedValue([]);

    await expect(run([5])).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("restricts team-wide attendee, event type and creator branches to accepted memberships", async () => {
    getTeamIdsWithPermission.mockResolvedValue([10]);
    mockPrisma.user.findMany = vi.fn().mockResolvedValue([]);
    mockPrisma.booking.groupBy = vi.fn().mockResolvedValue([]);

    await getBookings({
      user: mockUser,
      prisma: mockPrisma,
      kysely: mockKysely as unknown as Kysely<DB>,
      bookingListingByStatus: ["upcoming"],
      filters: {},
      take: 10,
      skip: 0,
    });

    const whereCalls = mockKysely._mockQueryBuilder.where.mock.calls as unknown[][];
    const acceptedPredicates = whereCalls.filter(
      ([column, operator, value]) => column === "Membership.accepted" && operator === "=" && value === true
    );
    const membershipTeamScopes = whereCalls.filter(([column]) => column === "Membership.teamId");
    expect(membershipTeamScopes).toHaveLength(3);
    expect(acceptedPredicates).toHaveLength(membershipTeamScopes.length);
  });

  describe("teamIds filter", () => {
    const runWithTeamIds = (teamIds: number[]) =>
      getBookings({
        user: mockUser,
        prisma: mockPrisma,
        kysely: mockKysely as unknown as Kysely<DB>,
        bookingListingByStatus: ["upcoming"],
        filters: { teamIds },
        take: 10,
        skip: 0,
      });

    beforeEach(() => {
      mockPrisma.membership.findMany = vi
        .fn()
        .mockResolvedValue([
          { teamId: 10, role: MembershipRole.MEMBER },
        ]) as typeof mockPrisma.membership.findMany;
      mockPrisma.booking.groupBy = vi.fn().mockResolvedValue([]);
      (mockPrisma.$queryRaw as ReturnType<typeof vi.fn>).mockClear();
    });

    it("rejects a filter that only targets teams the caller has no accepted membership in", async () => {
      await expect(runWithTeamIds([99])).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(mockPrisma.membership.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 1, accepted: true } })
      );
    });

    it("drops foreign team ids and keeps the plain member's own team", async () => {
      await runWithTeamIds([10, 99]);

      const [, joinedTeamIds] = (mockPrisma.$queryRaw as ReturnType<typeof vi.fn>).mock.calls[0] as [
        unknown,
        { values: number[] },
      ];
      expect(joinedTeamIds.values).toEqual([10]);
    });
  });

  it("should allow access when filtering by own userId", async () => {
    mockPrisma.user.findMany = vi.fn((args: { where?: { id?: { in?: number[] } } }) => {
      if (args?.where?.id?.in?.includes(1)) {
        return Promise.resolve([{ id: 1, email: "user@example.com" }]) as ReturnType<
          typeof mockPrisma.user.findMany
        >;
      }
      return Promise.resolve([]) as ReturnType<typeof mockPrisma.user.findMany>;
    });
    mockPrisma.eventType.findMany = vi.fn().mockResolvedValue([]);
    mockPrisma.booking.groupBy = vi.fn().mockResolvedValue([]);

    await expect(
      getBookings({
        user: mockUser,
        prisma: mockPrisma,
        kysely: mockKysely as unknown as Kysely<DB>,
        bookingListingByStatus: ["upcoming"],
        filters: {
          userIds: [1],
        },
        take: 10,
        skip: 0,
      })
    ).resolves.not.toThrow();
  });

  it("should throw BAD_REQUEST when filtering by non-existent userIds", async () => {
    mockPrisma.user.findMany = vi.fn().mockResolvedValue([]);
    mockPrisma.eventType.findMany = vi.fn().mockResolvedValue([]);
    mockPrisma.booking.groupBy = vi.fn().mockResolvedValue([]);

    await expect(
      getBookings({
        user: mockUser,
        prisma: mockPrisma,
        kysely: mockKysely as unknown as Kysely<DB>,
        bookingListingByStatus: ["upcoming"],
        filters: {
          userIds: [4],
        },
        take: 10,
        skip: 0,
      })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "The requested users do not exist.",
    });
  });

  it("should execute query via kysely when no userIds filter is provided", async () => {
    mockPrisma.user.findMany = vi.fn().mockResolvedValue([]);
    mockPrisma.eventType.findMany = vi.fn().mockResolvedValue([]);
    mockPrisma.booking.groupBy = vi.fn().mockResolvedValue([]);

    await getBookings({
      user: mockUser,
      prisma: mockPrisma,
      kysely: mockKysely as unknown as Kysely<DB>,
      bookingListingByStatus: ["upcoming"],
      filters: {},
      take: 10,
      skip: 0,
    });

    expect(
      (mockKysely as unknown as { executeQuery: ReturnType<typeof vi.fn> }).executeQuery
    ).toHaveBeenCalled();
  });

  it("should NOT fetch user IDs when no userIds filter is provided", async () => {
    mockPrisma.user.findMany = vi.fn().mockResolvedValue([]);
    mockPrisma.eventType.findMany = vi.fn().mockResolvedValue([]);
    mockPrisma.booking.groupBy = vi.fn().mockResolvedValue([]);

    await getBookings({
      user: mockUser,
      prisma: mockPrisma,
      kysely: mockKysely as unknown as Kysely<DB>,
      bookingListingByStatus: ["upcoming"],
      filters: {},
      take: 10,
      skip: 0,
    });

    expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
  });

  it("should use unionAll for combining booking queries", async () => {
    mockPrisma.user.findMany = vi.fn().mockResolvedValue([]);
    mockPrisma.booking.groupBy = vi.fn().mockResolvedValue([]);

    await getBookings({
      user: mockUser,
      prisma: mockPrisma,
      kysely: mockKysely as unknown as Kysely<DB>,
      bookingListingByStatus: ["upcoming"],
      filters: {},
      take: 10,
      skip: 0,
    });

    expect(mockKysely._mockQueryBuilder.unionAll).toHaveBeenCalled();
  });

  it("should apply DISTINCT on the outer select", async () => {
    mockPrisma.user.findMany = vi.fn().mockResolvedValue([]);
    mockPrisma.booking.groupBy = vi.fn().mockResolvedValue([]);

    await getBookings({
      user: mockUser,
      prisma: mockPrisma,
      kysely: mockKysely as unknown as Kysely<DB>,
      bookingListingByStatus: ["upcoming"],
      filters: {},
      take: 10,
      skip: 0,
    });

    expect(mockKysely._mockQueryBuilder.distinct).toHaveBeenCalled();
  });
});
