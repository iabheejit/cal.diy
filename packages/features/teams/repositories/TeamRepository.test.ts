import type { PrismaClient } from "@calcom/prisma/client";
import { Prisma } from "@calcom/prisma/client";
import { describe, expect, it, vi } from "vitest";
import { TeamRepository } from "./TeamRepository";

function setup() {
  const prisma = {
    team: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    eventType: { findMany: vi.fn() },
  };
  return { prisma, repository: new TeamRepository(prisma as unknown as PrismaClient) };
}

function p2002(target: unknown = ["slug"]) {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: "test",
    meta: { target },
  });
}

describe("TeamRepository", () => {
  describe("findBySlug", () => {
    it("only matches root teams that are not organizations and selects explicit fields", async () => {
      const { prisma, repository } = setup();
      prisma.team.findFirst.mockResolvedValue(null);

      await repository.findBySlug({ slug: "acme" });

      const args = prisma.team.findFirst.mock.calls[0][0];
      expect(args.where).toEqual({ slug: "acme", parentId: null, isOrganization: false });
      expect(args.select).toEqual({
        id: true,
        slug: true,
        name: true,
        bio: true,
        logoUrl: true,
        isPrivate: true,
        hideBookATeamMember: true,
        theme: true,
        brandColor: true,
        darkBrandColor: true,
      });
      expect(args).not.toHaveProperty("include");
    });
  });

  describe("findPublicEventTypesByTeamId", () => {
    it("excludes hidden and managed event types and orders by position then id", async () => {
      const { prisma, repository } = setup();
      prisma.eventType.findMany.mockResolvedValue([]);

      await repository.findPublicEventTypesByTeamId({ teamId: 4 });

      const args = prisma.eventType.findMany.mock.calls[0][0];
      expect(args.where).toEqual({
        teamId: 4,
        hidden: false,
        OR: [{ schedulingType: null }, { schedulingType: { not: "MANAGED" } }],
      });
      expect(args.orderBy).toEqual([{ position: "desc" }, { id: "asc" }]);
    });
  });

  describe("slug conflicts", () => {
    it("maps P2002 on create to BadRequest slug_taken", async () => {
      const { prisma, repository } = setup();
      prisma.team.create.mockRejectedValue(p2002());

      await expect(repository.createWithOwner({ name: "A", slug: "a", ownerId: 1 })).rejects.toMatchObject({
        code: "bad_request_error",
        message: "slug_taken",
      });
    });

    it("maps P2002 on update to BadRequest slug_taken", async () => {
      const { prisma, repository } = setup();
      prisma.team.update.mockRejectedValue(p2002());

      await expect(repository.update({ id: 1, data: { slug: "a" } })).rejects.toMatchObject({
        code: "bad_request_error",
        message: "slug_taken",
      });
    });

    it("maps a conflict reported by index name", async () => {
      const { prisma, repository } = setup();
      prisma.team.update.mockRejectedValue(p2002("Team_slug_root_key"));

      await expect(repository.update({ id: 1, data: { slug: "a" } })).rejects.toMatchObject({
        message: "slug_taken",
      });
    });

    it.each([
      ["name"],
      [null],
      [["name"]],
    ])("rethrows a P2002 that is not on the slug (target %j)", async (target) => {
      const { prisma, repository } = setup();
      const conflict = p2002(target);
      prisma.team.update.mockRejectedValue(conflict);
      prisma.team.create.mockRejectedValue(conflict);

      await expect(repository.update({ id: 1, data: {} })).rejects.toBe(conflict);
      await expect(repository.createWithOwner({ name: "A", slug: "a", ownerId: 1 })).rejects.toBe(conflict);
    });

    it("rethrows unrelated errors untouched", async () => {
      const { prisma, repository } = setup();
      const boom = new Error("db down");
      prisma.team.update.mockRejectedValue(boom);

      await expect(repository.update({ id: 1, data: {} })).rejects.toBe(boom);
    });
  });
});
