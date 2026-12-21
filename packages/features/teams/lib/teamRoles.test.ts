import { MembershipRole } from "@calcom/prisma/enums";
import { describe, expect, it } from "vitest";
import {
  canAssignRole,
  canManageMember,
  getInvitableRoles,
  getMemberActions,
  hasAtLeastRole,
} from "./teamRoles";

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

  describe("getMemberActions", () => {
    const roles = [MEMBER, ADMIN, OWNER];

    it("only offers leave on the viewer's own row, for every role", () => {
      for (const actorRole of roles) {
        expect(getMemberActions({ actorRole, targetRole: actorRole, isSelf: true })).toEqual({
          canChangeRole: false,
          canRemove: false,
          canLeave: true,
          assignableRoles: [],
        });
      }
    });

    it.each([
      [OWNER, MEMBER, true, [MEMBER, ADMIN, OWNER]],
      [OWNER, ADMIN, true, [MEMBER, ADMIN, OWNER]],
      [OWNER, OWNER, true, [MEMBER, ADMIN, OWNER]],
      [ADMIN, MEMBER, true, [MEMBER, ADMIN]],
      [ADMIN, ADMIN, false, []],
      [ADMIN, OWNER, false, []],
      [MEMBER, MEMBER, false, []],
      [MEMBER, ADMIN, false, []],
      [MEMBER, OWNER, false, []],
    ])("%s acting on %s: manage=%s", (actorRole, targetRole, canManage, assignableRoles) => {
      expect(getMemberActions({ actorRole, targetRole, isSelf: false })).toEqual({
        canChangeRole: canManage,
        canRemove: canManage,
        canLeave: false,
        assignableRoles,
      });
    });
  });

  it("lets owners invite any role, admins up to admin, members nobody", () => {
    expect(getInvitableRoles(OWNER)).toEqual([MEMBER, ADMIN, OWNER]);
    expect(getInvitableRoles(ADMIN)).toEqual([MEMBER, ADMIN]);
    expect(getInvitableRoles(MEMBER)).toEqual([]);
  });
});
