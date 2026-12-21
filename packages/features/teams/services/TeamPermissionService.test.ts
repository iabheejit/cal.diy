import { MembershipRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it } from "vitest";
import {
  type ITeamPermissionServiceDeps,
  isRoleAllowedFor,
  TeamPermissionService,
} from "./TeamPermissionService";

type Row = { userId: number; teamId: number; role: MembershipRole; accepted: boolean };

const TEAM = 10;
const OTHER_TEAM = 11;
const OWNER = 1;
const ADMIN = 2;
const MEMBER = 3;
const PENDING_ADMIN = 4;
const OUTSIDER = 5;

describe("TeamPermissionService", () => {
  let rows: Row[];
  let service: TeamPermissionService;

  beforeEach(() => {
    rows = [
      { userId: OWNER, teamId: TEAM, role: MembershipRole.OWNER, accepted: true },
      { userId: ADMIN, teamId: TEAM, role: MembershipRole.ADMIN, accepted: true },
      { userId: MEMBER, teamId: TEAM, role: MembershipRole.MEMBER, accepted: true },
      { userId: PENDING_ADMIN, teamId: TEAM, role: MembershipRole.ADMIN, accepted: false },
      { userId: MEMBER, teamId: OTHER_TEAM, role: MembershipRole.ADMIN, accepted: true },
    ];
    const membershipRepository: ITeamPermissionServiceDeps["membershipRepository"] = {
      findAcceptedRoleByUserIdAndTeamId: async ({ userId, teamId }) =>
        rows.find((row) => row.accepted && row.userId === userId && row.teamId === teamId)?.role ?? null,
      findAcceptedTeamRolesByUserId: async ({ userId }) =>
        rows
          .filter((row) => row.accepted && row.userId === userId)
          .map(({ teamId, role }) => ({ teamId, role })),
    };
    service = new TeamPermissionService({ membershipRepository });
  });

  describe("checkPermission", () => {
    it.each([OWNER, ADMIN, MEMBER])("lets accepted member %s read", async (userId) => {
      expect(await service.checkPermission({ userId, teamId: TEAM, permission: "eventType.read" })).toBe(
        true
      );
    });

    it.each([OUTSIDER, PENDING_ADMIN])("denies read to non-member or pending user %s", async (userId) => {
      expect(await service.checkPermission({ userId, teamId: TEAM, permission: "eventType.read" })).toBe(
        false
      );
    });

    it.each([
      "eventType.create",
      "eventType.update",
      "eventType.delete",
    ])("allows ADMIN and OWNER but not MEMBER for %s by default", async (permission) => {
      expect(await service.checkPermission({ userId: OWNER, teamId: TEAM, permission })).toBe(true);
      expect(await service.checkPermission({ userId: ADMIN, teamId: TEAM, permission })).toBe(true);
      expect(await service.checkPermission({ userId: MEMBER, teamId: TEAM, permission })).toBe(false);
    });

    it("denies a pending ADMIN invite and a non-member", async () => {
      const permission = "eventType.update";
      expect(await service.checkPermission({ userId: PENDING_ADMIN, teamId: TEAM, permission })).toBe(false);
      expect(await service.checkPermission({ userId: OUTSIDER, teamId: TEAM, permission })).toBe(false);
    });

    it("scopes the role to the team being checked", async () => {
      const permission = "eventType.update";
      expect(await service.checkPermission({ userId: MEMBER, teamId: OTHER_TEAM, permission })).toBe(true);
      expect(await service.checkPermission({ userId: MEMBER, teamId: TEAM, permission })).toBe(false);
    });

    it("honours custom fallback roles", async () => {
      const params = {
        teamId: TEAM,
        permission: "eventType.update",
        fallbackRoles: [MembershipRole.OWNER],
      };
      expect(await service.checkPermission({ userId: OWNER, ...params })).toBe(true);
      expect(await service.checkPermission({ userId: ADMIN, ...params })).toBe(false);
    });

    it("lets a custom role list grant non-admin roles", async () => {
      expect(
        await service.checkPermission({
          userId: MEMBER,
          teamId: TEAM,
          permission: "eventType.update",
          fallbackRoles: [MembershipRole.MEMBER],
        })
      ).toBe(true);
    });
  });

  describe("getTeamIdsWithPermission", () => {
    it("returns every accepted team for a read permission", async () => {
      expect(
        await service.getTeamIdsWithPermission({ userId: MEMBER, permission: "eventType.read" })
      ).toEqual([TEAM, OTHER_TEAM]);
    });

    it("returns only teams where the role is allowed for write permissions", async () => {
      expect(
        await service.getTeamIdsWithPermission({ userId: MEMBER, permission: "eventType.create" })
      ).toEqual([OTHER_TEAM]);
    });

    it("excludes pending memberships and returns nothing for outsiders", async () => {
      expect(
        await service.getTeamIdsWithPermission({ userId: PENDING_ADMIN, permission: "eventType.create" })
      ).toEqual([]);
      expect(
        await service.getTeamIdsWithPermission({ userId: OUTSIDER, permission: "eventType.read" })
      ).toEqual([]);
    });
  });
});

describe("isRoleAllowedFor", () => {
  const adminOwner = [MembershipRole.ADMIN, MembershipRole.OWNER];

  it("opens .read to every role when no fallback roles are given", () => {
    for (const role of Object.values(MembershipRole)) {
      expect(isRoleAllowedFor("eventType.read", role)).toBe(true);
    }
  });

  it("narrows .read to the supplied fallback roles", () => {
    expect(isRoleAllowedFor("team.read", MembershipRole.MEMBER, adminOwner)).toBe(false);
    expect(isRoleAllowedFor("team.read", MembershipRole.ADMIN, adminOwner)).toBe(true);
  });

  it("defaults non-read permissions to ADMIN and OWNER", () => {
    expect(isRoleAllowedFor("eventType.update", MembershipRole.MEMBER)).toBe(false);
    expect(isRoleAllowedFor("eventType.update", MembershipRole.OWNER)).toBe(true);
  });
});
