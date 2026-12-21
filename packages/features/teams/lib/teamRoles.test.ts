import { MembershipRole } from "@calcom/prisma/enums";
import { describe, expect, it } from "vitest";
import { canAssignRole, canManageMember, hasAtLeastRole } from "./teamRoles";

const { MEMBER, ADMIN, OWNER } = MembershipRole;

describe("teamRoles", () => {
  it("ranks MEMBER < ADMIN < OWNER", () => {
    expect(hasAtLeastRole(OWNER, ADMIN)).toBe(true);
    expect(hasAtLeastRole(ADMIN, ADMIN)).toBe(true);
    expect(hasAtLeastRole(MEMBER, ADMIN)).toBe(false);
  });

  it("lets owners manage anyone, admins only members, members nobody", () => {
    expect([MEMBER, ADMIN, OWNER].map((t) => canManageMember(OWNER, t))).toEqual([true, true, true]);
    expect([MEMBER, ADMIN, OWNER].map((t) => canManageMember(ADMIN, t))).toEqual([true, false, false]);
    expect([MEMBER, ADMIN, OWNER].map((t) => canManageMember(MEMBER, t))).toEqual([false, false, false]);
  });

  it("only lets owners assign the owner role", () => {
    expect([MEMBER, ADMIN, OWNER].map((r) => canAssignRole(OWNER, r))).toEqual([true, true, true]);
    expect([MEMBER, ADMIN, OWNER].map((r) => canAssignRole(ADMIN, r))).toEqual([true, true, false]);
    expect([MEMBER, ADMIN, OWNER].map((r) => canAssignRole(MEMBER, r))).toEqual([false, false, false]);
  });
});
