import { MembershipRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcSessionUser } from "../../../types";

const { mockGetTeamIdsWithPermission, mockCredentialFindMany } = vi.hoisted(() => ({
  mockGetTeamIdsWithPermission: vi.fn(),
  mockCredentialFindMany: vi.fn(),
}));

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({
  getTeamPermissionService: () => ({ getTeamIdsWithPermission: mockGetTeamIdsWithPermission }),
}));

vi.mock("@calcom/prisma", () => ({
  prisma: { credential: { findMany: (...args: unknown[]) => mockCredentialFindMany(...args) } },
}));

vi.mock("@calcom/app-store/utils", () => ({
  getAppFromSlug: vi.fn(async () => ({ name: "Some App" })),
}));

import { checkInvalidAppCredentials } from "./checkForInvalidAppCredentials";

describe("checkInvalidAppCredentials", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCredentialFindMany.mockResolvedValue([{ appId: "zoom" }]);
  });

  it("includes credentials of teams the user administers and never selects the key", async () => {
    mockGetTeamIdsWithPermission.mockResolvedValue([4, 9]);

    const result = await checkInvalidAppCredentials({
      ctx: { user: { id: 3 } as unknown as NonNullable<TrpcSessionUser> },
    });

    expect(result).toEqual([{ slug: "zoom", name: "Some App" }]);
    expect(mockGetTeamIdsWithPermission).toHaveBeenCalledWith({
      userId: 3,
      permission: "team.update",
      fallbackRoles: [MembershipRole.ADMIN, MembershipRole.OWNER],
    });
    expect(mockCredentialFindMany).toHaveBeenCalledWith({
      where: { OR: [{ userId: 3 }, { teamId: { in: [4, 9] } }], invalid: true },
      select: { appId: true },
    });
  });
});
