import { beforeEach, describe, expect, it, vi } from "vitest";

const { sync, logError, tx } = vi.hoisted(() => ({
  sync: vi.fn(),
  logError: vi.fn(),
  tx: {
    user: { findUnique: vi.fn() },
    profile: { upsert: vi.fn() },
    membership: { upsert: vi.fn() },
  },
}));

vi.mock("@calcom/prisma", () => ({
  prisma: { $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) },
}));
vi.mock("@calcom/lib/logger", () => ({
  default: { getSubLogger: () => ({ error: logError, warn: vi.fn(), info: vi.fn(), debug: vi.fn() }) },
}));
vi.mock("@calcom/features/teams/di/TeamEventHostSyncService.container", () => ({
  getTeamEventHostSyncService: () => ({ addAcceptedMemberToAssignAllEventTypes: sync }),
}));
vi.mock("@calcom/features/profile/repositories/ProfileRepository", () => ({
  ProfileRepository: { generateProfileUid: () => "uid" },
}));

import { createOrUpdateMemberships } from "./createOrUpdateMemberships";

const team = { id: 10, parentId: null, isOrganization: false };

describe("createOrUpdateMemberships", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tx.membership.upsert.mockResolvedValue({ id: 1, accepted: true });
    sync.mockResolvedValue(undefined);
  });

  it("syncs assign-all event type hosts for the new accepted member", async () => {
    await createOrUpdateMemberships({ user: { id: 7 }, team });

    expect(sync).toHaveBeenCalledWith({ teamId: 10, userId: 7 });
  });

  it("returns the membership and logs when the host sync fails", async () => {
    const error = new Error("db down");
    sync.mockRejectedValueOnce(error);

    const result = await createOrUpdateMemberships({ user: { id: 7 }, team });

    expect(result.membership).toEqual({ id: 1, accepted: true });
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining("Host sync failed"),
      expect.objectContaining({ teamId: 10, userId: 7, error })
    );
  });
});
