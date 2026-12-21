import { describe, expect, it, vi } from "vitest";
import type { PublicTeamDto } from "../repositories/TeamRepository";
import { TeamPublicService } from "./TeamPublicService";

function makeTeam(overrides: Partial<PublicTeamDto> = {}): PublicTeamDto {
  return {
    id: 1,
    slug: "acme",
    name: "Acme",
    bio: "We build",
    logoUrl: "/api/avatar/00000000-0000-0000-0000-000000000000.png",
    isPrivate: false,
    hideBookATeamMember: false,
    theme: null,
    brandColor: "#111111",
    darkBrandColor: "#eeeeee",
    ...overrides,
  };
}

const eventTypes = [
  { id: 10, slug: "rr", title: "RR", description: null, length: 30, schedulingType: "ROUND_ROBIN" as const },
];

const memberships = [
  {
    role: "OWNER" as const,
    accepted: true,
    user: { id: 1, name: "Ann", username: "ann", email: "ann@x.com", avatarUrl: null },
  },
  {
    role: "MEMBER" as const,
    accepted: false,
    user: { id: 2, name: "Pending", username: "p", email: "p@x.com", avatarUrl: null },
  },
];

function setup(team: PublicTeamDto | null) {
  const teamRepository = {
    findBySlug: vi.fn(async () => team),
    findPublicEventTypesByTeamId: vi.fn(async () => eventTypes),
  };
  const membershipRepository = { findByTeamIdIncludeUser: vi.fn(async () => memberships) };
  return {
    teamRepository,
    membershipRepository,
    service: new TeamPublicService({ teamRepository, membershipRepository }),
  };
}

describe("TeamPublicService.getPublicProfile", () => {
  it.each([
    { isPrivate: false, hideBookATeamMember: false, visible: true },
    { isPrivate: true, hideBookATeamMember: false, visible: false },
    { isPrivate: false, hideBookATeamMember: true, visible: false },
    { isPrivate: true, hideBookATeamMember: true, visible: false },
  ])("members visibility %j", async ({ isPrivate, hideBookATeamMember, visible }) => {
    const { service, membershipRepository } = setup(makeTeam({ isPrivate, hideBookATeamMember }));

    const dto = await service.getPublicProfile({ slug: "acme" });

    expect(dto?.membersVisible).toBe(visible);
    expect(dto?.members).toEqual(visible ? [{ name: "Ann", username: "ann", avatarUrl: null }] : []);
    // A hidden member list must never even be read, let alone leak.
    expect(membershipRepository.findByTeamIdIncludeUser).toHaveBeenCalledTimes(visible ? 1 : 0);
  });

  it("returns the profile and event types without member emails", async () => {
    const { service } = setup(makeTeam());

    const dto = await service.getPublicProfile({ slug: "ACME" });

    expect(dto).toMatchObject({ id: 1, slug: "acme", name: "Acme", eventTypes });
    expect(JSON.stringify(dto)).not.toContain("@x.com");
  });

  it("returns an empty event list for a team with no visible events", async () => {
    const { service, teamRepository } = setup(makeTeam());
    teamRepository.findPublicEventTypesByTeamId.mockResolvedValue([]);

    const dto = await service.getPublicProfile({ slug: "acme" });

    expect(dto?.eventTypes).toEqual([]);
  });

  it("returns null for an unknown, sub-team or org slug (repository finds nothing)", async () => {
    const { service, teamRepository } = setup(null);

    expect(await service.getPublicProfile({ slug: "nope" })).toBeNull();
    expect(teamRepository.findBySlug).toHaveBeenCalledWith({ slug: "nope" });
  });

  it.each([
    "team",
    "Settings",
    "_NEXT",
  ])("returns null for reserved slug %s without querying", async (slug) => {
    const { service, teamRepository } = setup(makeTeam());

    expect(await service.getPublicProfile({ slug })).toBeNull();
    expect(teamRepository.findBySlug).not.toHaveBeenCalled();
  });
});
