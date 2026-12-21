import type { UserRepository } from "@calcom/features/users/repositories/UserRepository";
import type { WatchlistRepository } from "@calcom/features/watchlist/lib/repository/WatchlistRepository";
import { describe, expect, it, vi } from "vitest";
import { OrganizationWatchlistQueryService } from "./OrganizationWatchlistQueryService";

describe("OrganizationWatchlistQueryService permission gate", () => {
  it("rejects when the real permission check denies access", async () => {
    const checkPermission = vi.fn().mockResolvedValue(false);
    const listWatchlistEntries = vi.fn();
    const service = new OrganizationWatchlistQueryService({
      watchlistRepo: { listWatchlistEntries } as unknown as WatchlistRepository,
      userRepo: {} as unknown as UserRepository,
      permissionCheckService: { checkPermission },
    });

    await expect(service.listWatchlistEntries({ organizationId: 1, userId: 2 } as never)).rejects.toThrow();
    expect(checkPermission).toHaveBeenCalled();
    expect(listWatchlistEntries).not.toHaveBeenCalled();
  });
});
