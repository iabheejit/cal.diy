import { MembershipRole } from "@calcom/prisma/enums";
import { describe, expect, it, vi } from "vitest";

const getTeamPermissionService = vi.hoisted(() => vi.fn());
vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({ getTeamPermissionService }));

import { TeamAccessUseCase } from "./teamAccessUseCase";

type Memberships = Parameters<TeamAccessUseCase["filterTeamsByEventTypeReadPermission"]>[0];

function membership(
  teamId: number,
  role: MembershipRole,
  opts: { accepted?: boolean; isOrganization?: boolean } = {}
) {
  return {
    role,
    accepted: opts.accepted ?? true,
    team: { id: teamId, isOrganization: opts.isOrganization ?? false },
  } as unknown as Memberships[number];
}

describe("TeamAccessUseCase", () => {
  it("keeps accepted non-org memberships of every role without any permission lookups", async () => {
    const result = await new TeamAccessUseCase().filterTeamsByEventTypeReadPermission([
      membership(1, MembershipRole.MEMBER),
      membership(2, MembershipRole.ADMIN),
      membership(3, MembershipRole.OWNER),
    ]);

    expect(result.map((m) => m.team.id)).toEqual([1, 2, 3]);
    expect(getTeamPermissionService).not.toHaveBeenCalled();
  });

  it("drops organizations and pending invites", async () => {
    const result = await new TeamAccessUseCase().filterTeamsByEventTypeReadPermission([
      membership(1, MembershipRole.OWNER, { isOrganization: true }),
      membership(2, MembershipRole.ADMIN, { accepted: false }),
      membership(3, MembershipRole.MEMBER),
    ]);

    expect(result.map((m) => m.team.id)).toEqual([3]);
  });
});
