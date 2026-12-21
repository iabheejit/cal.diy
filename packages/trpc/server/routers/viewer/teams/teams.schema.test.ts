import { MembershipRole } from "@calcom/prisma/enums";
import { describe, expect, it } from "vitest";
import {
  ZChangeMemberRoleInputSchema,
  ZCreateTeamInputSchema,
  ZInviteMemberInputSchema,
  ZTeamIdInputSchema,
} from "./teams.schema";

describe("teams schemas", () => {
  it("rejects an empty or whitespace-only team name", () => {
    expect(ZCreateTeamInputSchema.safeParse({ name: "" }).success).toBe(false);
    expect(ZCreateTeamInputSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(ZCreateTeamInputSchema.safeParse({ name: "Acme" }).success).toBe(true);
  });

  it("rejects a malformed invite email and defaults the role to MEMBER", () => {
    expect(ZInviteMemberInputSchema.safeParse({ teamId: 1, email: "not-an-email" }).success).toBe(false);
    const parsed = ZInviteMemberInputSchema.parse({ teamId: 1, email: "a@example.com" });
    expect(parsed.role).toBe(MembershipRole.MEMBER);
  });

  it("rejects non-integer and non-positive team ids", () => {
    expect(ZTeamIdInputSchema.safeParse({ teamId: 1.5 }).success).toBe(false);
    expect(ZTeamIdInputSchema.safeParse({ teamId: 0 }).success).toBe(false);
    expect(ZTeamIdInputSchema.safeParse({ teamId: 3 }).success).toBe(true);
  });

  it("rejects unknown roles", () => {
    expect(
      ZChangeMemberRoleInputSchema.safeParse({ teamId: 1, memberUserId: 2, role: "SUPERUSER" }).success
    ).toBe(false);
  });
});
