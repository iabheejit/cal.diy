import { MembershipRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetTeamIdsWithPermission, mockMembershipFindFirst } = vi.hoisted(() => ({
  mockGetTeamIdsWithPermission: vi.fn(),
  mockMembershipFindFirst: vi.fn(),
}));

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({
  getTeamPermissionService: () => ({ getTeamIdsWithPermission: mockGetTeamIdsWithPermission }),
}));

vi.mock("@calcom/prisma", () => ({
  default: { membership: { findFirst: (...args: unknown[]) => mockMembershipFindFirst(...args) } },
}));

import { isAdminForUser } from "./outOfOffice.utils";

describe("isAdminForUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows an admin of a team the target is an accepted member of", async () => {
    mockGetTeamIdsWithPermission.mockResolvedValue([10]);
    mockMembershipFindFirst.mockResolvedValue({ id: 1 });

    await expect(isAdminForUser(1, 2)).resolves.toBe(true);
    expect(mockGetTeamIdsWithPermission).toHaveBeenCalledWith({
      userId: 1,
      permission: "ooo.update",
      fallbackRoles: [MembershipRole.ADMIN, MembershipRole.OWNER],
    });
    expect(mockMembershipFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 2, accepted: true, teamId: { in: [10] } } })
    );
  });

  it("denies an admin of a team the target does not belong to", async () => {
    mockGetTeamIdsWithPermission.mockResolvedValue([10]);
    mockMembershipFindFirst.mockResolvedValue(null);

    await expect(isAdminForUser(1, 2)).resolves.toBe(false);
  });

  it("denies a caller who administers no team", async () => {
    mockGetTeamIdsWithPermission.mockResolvedValue([]);

    await expect(isAdminForUser(1, 2)).resolves.toBe(false);
    expect(mockMembershipFindFirst).not.toHaveBeenCalled();
  });
});
