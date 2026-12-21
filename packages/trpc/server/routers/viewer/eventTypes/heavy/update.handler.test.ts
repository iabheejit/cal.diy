import { describe, it, expect, vi } from "vitest";

import { Prisma } from "@calcom/prisma/client";

import { updateHandler } from "./update.handler";

function buildCtx(existing: { schedulingType: string | null; teamId: number | null }) {
  const findUniqueOrThrow = vi.fn().mockResolvedValue({
    title: "t",
    locations: [],
    hosts: [],
    hostGroups: [],
    children: [],
    fieldTranslations: [],
    schedulingType: existing.schedulingType,
    assignAllTeamMembers: false,
    team: existing.teamId ? { id: existing.teamId, parentId: null, members: [] } : null,
  });
  return {
    findUniqueOrThrow,
    ctx: {
      user: { id: 1, organizationId: null, profile: { organizationId: null } },
      prisma: { eventType: { findUniqueOrThrow } },
    },
  };
}

describe("update.handler team scheduling type validation", () => {
  const call = (
    existing: { schedulingType: string | null; teamId: number | null },
    input: Record<string, unknown>
  ) => {
    const { ctx } = buildCtx(existing);
    return updateHandler({ ctx, input: { id: 5, ...input } } as unknown as Parameters<
      typeof updateHandler
    >[0]);
  };

  it.each([
    ["MANAGED from input", { schedulingType: null }, { schedulingType: "MANAGED" }],
    ["null from input", { schedulingType: "ROUND_ROBIN" }, { schedulingType: null }],
    ["MANAGED existing with hosts change", { schedulingType: "MANAGED" }, { hosts: [] }],
    ["null existing with hosts change", { schedulingType: null }, { hosts: [{ userId: 1 }] }],
  ])("rejects team events with %s", async (_name, existing, input) => {
    await expect(call({ teamId: 3, ...existing }, input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});


describe("update.handler", () => {
  describe("bookingFields null to Prisma.DbNull transformation", () => {
    function transformBookingFields(
      bookingFields: null | undefined | Prisma.InputJsonValue
    ): typeof Prisma.DbNull | Prisma.InputJsonValue | undefined {
      return bookingFields === null ? Prisma.DbNull : (bookingFields as Prisma.InputJsonValue | undefined);
    }

    it("should convert null to Prisma.DbNull", () => {
      const result = transformBookingFields(null);
      expect(result).toBe(Prisma.DbNull);
    });

    it("should pass through undefined as-is", () => {
      const result = transformBookingFields(undefined);
      expect(result).toBeUndefined();
    });

    it("should pass through an array of booking fields as-is", () => {
      const bookingFieldsArray = [
        {
          name: "email",
          type: "email",
          label: "Email",
          required: true,
          hidden: false,
        },
        {
          name: "name",
          type: "name",
          label: "Name",
          required: true,
          hidden: false,
        },
      ];

      const result = transformBookingFields(bookingFieldsArray);
      expect(result).toEqual(bookingFieldsArray);
    });

    it("should pass through an empty array as-is", () => {
      const result = transformBookingFields([]);
      expect(result).toEqual([]);
    });

    it("should distinguish between null and empty array", () => {
      const nullResult = transformBookingFields(null);
      const emptyArrayResult = transformBookingFields([]);

      expect(nullResult).toBe(Prisma.DbNull);
      expect(emptyArrayResult).toEqual([]);
      expect(nullResult).not.toEqual(emptyArrayResult);
    });
  });
});
