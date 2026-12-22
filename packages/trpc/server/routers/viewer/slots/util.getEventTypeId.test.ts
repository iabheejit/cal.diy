import { TeamPublicService } from "@calcom/features/teams/services/TeamPublicService";
import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IAvailableSlotsService } from "./util";
import { AvailableSlotsService } from "./util";

const orgDetails = { currentOrgDomain: null, isValidOrgDomain: false };

describe("AvailableSlotsService.getEventTypeId", () => {
  // The real TeamPublicService is used so slug normalisation and reserved-slug handling are covered, not mocked.
  const teamRepo = { findBySlug: vi.fn(), findPublicEventTypesByTeamId: vi.fn() };
  const eventTypeRepo = { findFirstEventTypeId: vi.fn() };
  const userRepo = { findUsersByUsername: vi.fn() };
  let service: AvailableSlotsService;

  const getEventTypeId = (args: { slug?: string; eventTypeSlug?: string; isTeamEvent: boolean }) =>
    (
      service as unknown as {
        getEventTypeId: (
          a: typeof args & { organizationDetails: typeof orgDetails }
        ) => Promise<number | null>;
      }
    ).getEventTypeId({ ...args, organizationDetails: orgDetails });

  beforeEach(() => {
    vi.resetAllMocks();
    service = new AvailableSlotsService({
      teamPublicService: new TeamPublicService({
        teamRepository: teamRepo,
        membershipRepository: { findAcceptedByTeamIdIncludePublicUser: vi.fn() },
      }),
      eventTypeRepo,
      userRepo,
    } as unknown as IAvailableSlotsService);
  });

  it("resolves a team event by team slug and event slug", async () => {
    teamRepo.findBySlug.mockResolvedValue({ id: 7, slug: "acme" });
    eventTypeRepo.findFirstEventTypeId.mockResolvedValue({ id: 42 });

    await expect(getEventTypeId({ slug: "acme", eventTypeSlug: "rr", isTeamEvent: true })).resolves.toBe(42);

    expect(teamRepo.findBySlug).toHaveBeenCalledWith({ slug: "acme" });
    expect(eventTypeRepo.findFirstEventTypeId).toHaveBeenCalledWith({ slug: "rr", teamId: 7 });
    expect(userRepo.findUsersByUsername).not.toHaveBeenCalled();
  });

  it("resolves a mixed-case team slug through the public team lookup", async () => {
    teamRepo.findBySlug.mockResolvedValue({ id: 7, slug: "acme" });
    eventTypeRepo.findFirstEventTypeId.mockResolvedValue({ id: 42 });

    await expect(getEventTypeId({ slug: "AcMe", eventTypeSlug: "rr", isTeamEvent: true })).resolves.toBe(42);

    expect(teamRepo.findBySlug).toHaveBeenCalledWith({ slug: "acme" });
    expect(eventTypeRepo.findFirstEventTypeId).toHaveBeenCalledWith({ slug: "rr", teamId: 7 });
  });

  it("throws NOT_FOUND for a reserved slug without querying", async () => {
    await expect(
      getEventTypeId({ slug: "settings", eventTypeSlug: "rr", isTeamEvent: true })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(teamRepo.findBySlug).not.toHaveBeenCalled();
  });

  it("throws NOT_FOUND for an unknown team slug", async () => {
    teamRepo.findBySlug.mockResolvedValue(null);

    await expect(
      getEventTypeId({ slug: "nope", eventTypeSlug: "rr", isTeamEvent: true })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(eventTypeRepo.findFirstEventTypeId).not.toHaveBeenCalled();
  });

  it("throws NOT_FOUND when the event slug only exists in another team", async () => {
    teamRepo.findBySlug.mockResolvedValue({ id: 7, slug: "acme" });
    eventTypeRepo.findFirstEventTypeId.mockImplementation(async ({ teamId }: { teamId: number }) =>
      teamId === 8 ? { id: 99 } : null
    );

    const promise = getEventTypeId({ slug: "acme", eventTypeSlug: "other-team-event", isTeamEvent: true });
    await expect(promise).rejects.toBeInstanceOf(TRPCError);
    await expect(promise).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("throws NOT_FOUND for a personal username when isTeamEvent is true", async () => {
    teamRepo.findBySlug.mockResolvedValue(null);
    userRepo.findUsersByUsername.mockResolvedValue([{ id: 5 }]);

    await expect(
      getEventTypeId({ slug: "alice", eventTypeSlug: "intro", isTeamEvent: true })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(userRepo.findUsersByUsername).not.toHaveBeenCalled();
  });

  it("keeps the personal path unchanged when isTeamEvent is false", async () => {
    userRepo.findUsersByUsername.mockResolvedValue([{ id: 5 }]);
    eventTypeRepo.findFirstEventTypeId.mockResolvedValue({ id: 11 });

    await expect(getEventTypeId({ slug: "alice", eventTypeSlug: "intro", isTeamEvent: false })).resolves.toBe(
      11
    );

    expect(teamRepo.findBySlug).not.toHaveBeenCalled();
    expect(eventTypeRepo.findFirstEventTypeId).toHaveBeenCalledWith({ slug: "intro", userId: 5 });
  });

  it("returns null without querying when slugs are missing", async () => {
    await expect(
      getEventTypeId({ slug: undefined, eventTypeSlug: "x", isTeamEvent: true })
    ).resolves.toBeNull();
    expect(teamRepo.findBySlug).not.toHaveBeenCalled();
  });
});
