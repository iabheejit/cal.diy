import { getTeamPermissionService } from "@calcom/features/teams/di/TeamPermissionService.container";
import type { TeamPermissionService } from "@calcom/features/teams/services/TeamPermissionService";
import { MembershipRole } from "@calcom/prisma/enums";
import type { TrpcSessionUser } from "@calcom/trpc/server/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateWrongAssignmentReportStatusHandler } from "./updateWrongAssignmentReportStatus.handler";

const { findTeamIdById, updateStatus } = vi.hoisted(() => ({
  findTeamIdById: vi.fn(),
  updateStatus: vi.fn(),
}));

vi.mock("@calcom/features/bookings/repositories/WrongAssignmentReportRepository", () => ({
  WrongAssignmentReportRepository: class {
    findTeamIdById = findTeamIdById;
    updateStatus = updateStatus;
  },
}));
vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({
  getTeamPermissionService: vi.fn(),
}));
vi.mock("@calcom/prisma", () => ({ default: {}, prisma: {} }));

describe("updateWrongAssignmentReportStatusHandler", () => {
  const checkPermission = vi.fn();
  const user = { id: 7 } as NonNullable<TrpcSessionUser>;
  const input = { reportId: "report-1", status: "RESOLVED" } as const;

  beforeEach(() => {
    vi.clearAllMocks();
    findTeamIdById.mockResolvedValue({ id: "report-1", teamId: 10 });
    updateStatus.mockResolvedValue({ id: "report-1", status: "RESOLVED" });
    vi.mocked(getTeamPermissionService).mockReturnValue({
      checkPermission,
    } as unknown as TeamPermissionService);
  });

  it("rejects a user who is not a member of the report's team", async () => {
    checkPermission.mockResolvedValue(false);

    await expect(updateWrongAssignmentReportStatusHandler({ ctx: { user }, input })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it("rejects a member of a different team than the report's", async () => {
    checkPermission.mockImplementation(async ({ teamId }: { teamId: number }) => teamId === 20);

    await expect(updateWrongAssignmentReportStatusHandler({ ctx: { user }, input })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it("rejects everyone when the report has no team", async () => {
    findTeamIdById.mockResolvedValue({ id: "report-1", teamId: null });
    checkPermission.mockResolvedValue(true);

    await expect(updateWrongAssignmentReportStatusHandler({ ctx: { user }, input })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it("allows an admin of the report's team", async () => {
    checkPermission.mockResolvedValue(true);

    const result = await updateWrongAssignmentReportStatusHandler({ ctx: { user }, input });

    expect(checkPermission).toHaveBeenCalledWith({
      userId: 7,
      teamId: 10,
      permission: "booking.update",
      fallbackRoles: [MembershipRole.ADMIN, MembershipRole.OWNER],
    });
    expect(updateStatus).toHaveBeenCalledWith({ id: "report-1", status: "RESOLVED", reviewedById: 7 });
    expect(result.success).toBe(true);
  });

  it("returns NOT_FOUND for an unknown report", async () => {
    findTeamIdById.mockResolvedValue(null);

    await expect(updateWrongAssignmentReportStatusHandler({ ctx: { user }, input })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
