import { TeamPermissionService } from "@calcom/features/teams/services/TeamPermissionService";
import { UserRepository } from "@calcom/features/users/repositories/UserRepository";
import type { PrismaClient } from "@calcom/prisma";
import { MembershipRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BookingRepository } from "../repositories/BookingRepository";
import { BookingAccessService } from "./BookingAccessService";

vi.mock("../repositories/BookingRepository");
vi.mock("@calcom/features/users/repositories/UserRepository");
vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({
  getTeamPermissionService: vi.fn(),
}));

vi.mock("@calcom/prisma", () => ({
  default: {},
  prisma: {},
}));

type FakeMembership = { userId: number; teamId: number; role: MembershipRole; accepted: boolean };

// Mirrors the real repository contract: only accepted memberships are ever returned.
const buildPermissionService = (memberships: FakeMembership[]) =>
  new TeamPermissionService({
    membershipRepository: {
      findAcceptedRoleByUserIdAndTeamId: async ({ userId, teamId }) =>
        memberships.find((m) => m.userId === userId && m.teamId === teamId && m.accepted)?.role ?? null,
      findAcceptedTeamRolesByUserId: async ({ userId }) =>
        memberships
          .filter((m) => m.userId === userId && m.accepted)
          .map(({ teamId, role }) => ({ teamId, role })),
    },
  });

describe("BookingAccessService", () => {
  let mockPrismaClient: PrismaClient;
  let mockBookingRepo: {
    findByUidIncludeEventType: ReturnType<typeof vi.fn>;
  };
  let mockUserRepo: {
    getUserOrganizationAndTeams: ReturnType<typeof vi.fn>;
  };

  const buildService = (memberships: FakeMembership[] = []) =>
    new BookingAccessService(mockPrismaClient, buildPermissionService(memberships));

  beforeEach(() => {
    vi.clearAllMocks();

    mockPrismaClient = {} as PrismaClient;

    mockBookingRepo = {
      findByUidIncludeEventType: vi.fn(),
    };

    mockUserRepo = {
      getUserOrganizationAndTeams: vi.fn(),
    };

    vi.mocked(BookingRepository).mockImplementation(function () {
      return mockBookingRepo as unknown as BookingRepository;
    });
    vi.mocked(UserRepository).mockImplementation(function () {
      return mockUserRepo as unknown as UserRepository;
    });
  });

  describe("doesUserIdHaveAccessToBooking", () => {
    describe("Case 1: Booking Organizer", () => {
      it("should return true when user is the booking organizer", async () => {
        const mockBooking = {
          userId: 123,
          eventType: null,
          attendees: [],
        };

        mockBookingRepo.findByUidIncludeEventType.mockResolvedValue(mockBooking);

        const result = await buildService().doesUserIdHaveAccessToBooking({
          userId: 123,
          bookingUid: "test-booking-uid",
        });

        expect(result).toBe(true);
        expect(mockBookingRepo.findByUidIncludeEventType).toHaveBeenCalledWith({
          bookingUid: "test-booking-uid",
        });
      });

      it("should return false when user is not the organizer and booking has no team", async () => {
        const mockBooking = {
          userId: 456,
          eventType: null,
          attendees: [],
        };

        mockBookingRepo.findByUidIncludeEventType.mockResolvedValue(mockBooking);
        mockUserRepo.getUserOrganizationAndTeams.mockResolvedValue(null);

        const result = await buildService().doesUserIdHaveAccessToBooking({
          userId: 123,
          bookingUid: "test-booking-uid",
        });

        expect(result).toBe(false);
      });
    });

    describe("Case 2: Booking Host", () => {
      it("should return true when user is a host in eventType.hosts", async () => {
        const mockBooking = {
          userId: 456,
          user: { id: 456, email: "organizer@example.com" },
          eventType: {
            hosts: [
              { userId: 123, user: { email: "host@example.com" } },
              { userId: 789, user: { email: "other-host@example.com" } },
            ],
            users: [],
          },
          attendees: [{ email: "host@example.com" }],
        };

        mockBookingRepo.findByUidIncludeEventType.mockResolvedValue(mockBooking);

        const result = await buildService().doesUserIdHaveAccessToBooking({
          userId: 123,
          bookingUid: "test-booking-uid",
        });

        expect(result).toBe(true);
      });

      it("should return true when user is in eventType.users", async () => {
        const mockBooking = {
          userId: 456,
          user: { id: 456, email: "organizer@example.com" },
          eventType: {
            hosts: [],
            users: [
              { id: 123, email: "user@example.com" },
              { id: 789, email: "other-user@example.com" },
            ],
          },
          attendees: [{ email: "user@example.com" }],
        };

        mockBookingRepo.findByUidIncludeEventType.mockResolvedValue(mockBooking);

        const result = await buildService().doesUserIdHaveAccessToBooking({
          userId: 123,
          bookingUid: "test-booking-uid",
        });

        expect(result).toBe(true);
      });

      it("should return false when user is not a host", async () => {
        const mockBooking = {
          userId: 456,
          user: { id: 456, email: "organizer@example.com" },
          eventType: {
            hosts: [{ userId: 789, user: { email: "host@example.com" } }],
            users: [],
          },
          attendees: [{ email: "host@example.com" }],
        };

        mockBookingRepo.findByUidIncludeEventType.mockResolvedValue(mockBooking);
        mockUserRepo.getUserOrganizationAndTeams.mockResolvedValue(null);

        const result = await buildService().doesUserIdHaveAccessToBooking({
          userId: 123,
          bookingUid: "test-booking-uid",
        });

        expect(result).toBe(false);
      });
    });

    describe("Case 3: Team Event Access", () => {
      const teamBooking = { userId: 456, eventType: { teamId: 100 }, attendees: [] };
      const check = (memberships: FakeMembership[]) =>
        buildService(memberships).doesUserIdHaveAccessToBooking({
          userId: 123,
          bookingUid: "test-booking-uid",
        });

      beforeEach(() => {
        mockBookingRepo.findByUidIncludeEventType.mockResolvedValue(teamBooking);
      });

      it("denies a user who is not a member of the team", async () => {
        expect(await check([])).toBe(false);
      });

      it("denies an admin of a different team", async () => {
        expect(await check([{ userId: 123, teamId: 999, role: MembershipRole.ADMIN, accepted: true }])).toBe(
          false
        );
      });

      it("denies a plain MEMBER of the team", async () => {
        expect(await check([{ userId: 123, teamId: 100, role: MembershipRole.MEMBER, accepted: true }])).toBe(
          false
        );
      });

      it("denies an ADMIN whose invite is still pending", async () => {
        expect(await check([{ userId: 123, teamId: 100, role: MembershipRole.ADMIN, accepted: false }])).toBe(
          false
        );
      });

      it("allows an accepted ADMIN", async () => {
        expect(await check([{ userId: 123, teamId: 100, role: MembershipRole.ADMIN, accepted: true }])).toBe(
          true
        );
      });

      it("allows an accepted OWNER", async () => {
        expect(await check([{ userId: 123, teamId: 100, role: MembershipRole.OWNER, accepted: true }])).toBe(
          true
        );
      });

      it("still allows the booking organizer without any membership", async () => {
        expect(
          await buildService().doesUserIdHaveAccessToBooking({ userId: 456, bookingUid: "test-booking-uid" })
        ).toBe(true);
      });

      it("asks for booking.readTeamBookings restricted to OWNER and ADMIN", async () => {
        const permissionService = buildPermissionService([]);
        const spy = vi.spyOn(permissionService, "checkPermission");
        await new BookingAccessService(mockPrismaClient, permissionService).doesUserIdHaveAccessToBooking({
          userId: 123,
          bookingUid: "test-booking-uid",
        });
        expect(spy).toHaveBeenCalledWith({
          userId: 123,
          teamId: 100,
          permission: "booking.readTeamBookings",
          fallbackRoles: [MembershipRole.OWNER, MembershipRole.ADMIN],
        });
      });
    });

    describe("Case 4: Org Admin Access (Personal Bookings)", () => {
      beforeEach(() => {
        mockBookingRepo.findByUidIncludeEventType.mockResolvedValue({
          userId: 456,
          eventType: null,
          attendees: [],
        });
        mockUserRepo.getUserOrganizationAndTeams.mockResolvedValue({ organizationId: 200, teams: [] });
      });

      it("allows an accepted admin of the organizer's organization", async () => {
        const result = await buildService([
          { userId: 123, teamId: 200, role: MembershipRole.ADMIN, accepted: true },
        ]).doesUserIdHaveAccessToBooking({ userId: 123, bookingUid: "test-booking-uid" });
        expect(result).toBe(true);
      });

      it("denies a user outside the organization", async () => {
        const result = await buildService().doesUserIdHaveAccessToBooking({
          userId: 123,
          bookingUid: "test-booking-uid",
        });
        expect(result).toBe(false);
      });
    });

    describe("Case 5: Team Admin Access (Personal Bookings)", () => {
      const personalBooking = { userId: 456, eventType: null, attendees: [] };
      const check = (memberships: FakeMembership[]) =>
        buildService(memberships).doesUserIdHaveAccessToBooking({
          userId: 123,
          bookingUid: "test-booking-uid",
        });

      beforeEach(() => {
        mockBookingRepo.findByUidIncludeEventType.mockResolvedValue(personalBooking);
        mockUserRepo.getUserOrganizationAndTeams.mockResolvedValue({
          organizationId: null,
          teams: [{ teamId: 300 }, { teamId: 400 }],
        });
      });

      it("allows an admin of a team the organizer belongs to", async () => {
        expect(await check([{ userId: 123, teamId: 400, role: MembershipRole.ADMIN, accepted: true }])).toBe(
          true
        );
      });

      it("denies an admin of a team the organizer does not belong to", async () => {
        expect(await check([{ userId: 123, teamId: 999, role: MembershipRole.ADMIN, accepted: true }])).toBe(
          false
        );
      });

      it("denies a plain MEMBER of the organizer's team", async () => {
        expect(await check([{ userId: 123, teamId: 300, role: MembershipRole.MEMBER, accepted: true }])).toBe(
          false
        );
      });

      it("denies a user with no memberships", async () => {
        expect(await check([])).toBe(false);
      });

      it("denies an admin whose invite is still pending", async () => {
        expect(await check([{ userId: 123, teamId: 300, role: MembershipRole.ADMIN, accepted: false }])).toBe(
          false
        );
      });
    });
  });
});
