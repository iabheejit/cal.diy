import type { PrismaClient } from "@calcom/prisma/client";
import { describe, expect, it, vi } from "vitest";
import { MembershipRepository } from "./MembershipRepository";

function setup(deleted: number) {
  const tx = {
    membership: { deleteMany: vi.fn(async () => ({ count: deleted })) },
    host: { deleteMany: vi.fn(async () => ({ count: 0 })) },
  };
  const repository = new MembershipRepository({
    $transaction: async (run: (client: typeof tx) => Promise<void>) => run(tx),
  } as unknown as PrismaClient);
  return { tx, repository };
}

describe("MembershipRepository.deletePendingById", () => {
  it("deletes only the unaccepted membership, then the user's host rows in that team", async () => {
    const { tx, repository } = setup(1);
    await repository.deletePendingById({ id: 5, userId: 4, teamId: 10 });
    expect(tx.membership.deleteMany).toHaveBeenCalledWith({
      where: { id: 5, userId: 4, teamId: 10, accepted: false },
    });
    expect(tx.host.deleteMany).toHaveBeenCalledWith({ where: { userId: 4, eventType: { teamId: 10 } } });
  });

  it("leaves host rows alone when nothing was deleted", async () => {
    const { tx, repository } = setup(0);
    await repository.deletePendingById({ id: 5, userId: 4, teamId: 10 });
    expect(tx.host.deleteMany).not.toHaveBeenCalled();
  });
});
