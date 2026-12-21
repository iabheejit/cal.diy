import type { PrismaClient } from "@calcom/prisma";
import type { TRPCError } from "@trpc/server";
import { describe, expect, it, vi } from "vitest";
import type { authedProcedure } from "../../../procedures/authedProcedure";
import { ZDeleteInputSchema } from "../delete.schema";
import { ZGetInputSchema } from "../get.schema";
import { createEventPbacProcedure } from "../util";

vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({
  getTeamPermissionService: () => ({ checkPermission: vi.fn().mockResolvedValue(false) }),
}));

const getMiddleware = (procedure: ReturnType<typeof authedProcedure>) =>
  procedure._def.middlewares[procedure._def.middlewares.length - 1];

describe("event type id/eventTypeId confusion", () => {
  it.each([
    ["get", ZGetInputSchema],
    ["delete", ZDeleteInputSchema],
  ])("%s schema rejects an extra eventTypeId alongside id", (_name, schema) => {
    expect(schema.safeParse({ id: 99, eventTypeId: 1 }).success).toBe(false);
    expect(schema.safeParse({ id: 99 }).success).toBe(true);
  });

  it("procedure rejects differing id and eventTypeId without touching the database", async () => {
    const findUnique = vi.fn();
    const prisma = { eventType: { findUnique } } as unknown as PrismaClient;
    const next = vi.fn();
    const middleware = getMiddleware(createEventPbacProcedure("eventType.delete"));

    await expect(
      middleware({
        ctx: { user: { id: 1 }, prisma },
        input: { id: 99, eventTypeId: 1 },
        next,
        path: "test",
        type: "mutation",
        getRawInput: async () => ({}),
        meta: undefined,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" } satisfies Partial<TRPCError>);
    expect(findUnique).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });
});
