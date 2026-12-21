import type { GetServerSidePropsContext } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getPublicSummary = vi.fn();
const getPublicEvent = vi.fn();
const getServerSession = vi.fn();

vi.mock("@calcom/features/teams/di/TeamPublicService.container", () => ({
  getTeamPublicService: () => ({ getPublicSummary }),
}));
vi.mock("@calcom/features/eventtypes/repositories/EventRepository", () => ({
  EventRepository: { getPublicEvent: (...args: unknown[]) => getPublicEvent(...args) },
}));
vi.mock("@calcom/features/auth/lib/getServerSession", () => ({
  getServerSession: (...args: unknown[]) => getServerSession(...args),
}));
vi.mock("@server/lib/[user]/[type]/getServerSideProps", () => ({
  processReschedule: vi.fn(),
  processSeatedEvent: vi.fn(),
}));

import { getServerSideProps } from "./getServerSideProps";

const ctx = (params: Record<string, string> | undefined, query: Record<string, string> = {}) =>
  ({ params, query, req: {} }) as unknown as GetServerSidePropsContext;

const team = {
  id: 7,
  slug: "acme",
  name: "Acme",
  logoUrl: null,
  isPrivate: false,
  theme: "dark",
  brandColor: "#111111",
  darkBrandColor: "#eeeeee",
};

const event = (overrides: Record<string, unknown> = {}) => ({
  id: 99,
  slug: "intro",
  hidden: false,
  teamId: 7,
  schedulingType: "ROUND_ROBIN",
  hosts: [{ user: { username: "ann" } }],
  subsetOfHosts: [{ user: { username: "ann" } }],
  ...overrides,
});

describe("team/[slug]/[type] getServerSideProps", () => {
  beforeEach(() => {
    getPublicSummary.mockReset().mockResolvedValue(team);
    getPublicEvent.mockReset().mockResolvedValue(event());
    getServerSession.mockReset().mockResolvedValue(null);
  });

  it("calls getPublicEvent as a team event and returns booker props with team branding", async () => {
    const result = await getServerSideProps(ctx({ slug: "acme", type: "intro" }));

    expect(getPublicEvent).toHaveBeenCalledWith(
      { username: "acme", eventSlug: "intro", isTeamEvent: true, org: null, fromRedirectOfNonOrgLink: false },
      undefined
    );
    expect(result).toMatchObject({
      props: {
        isTeamEvent: true,
        user: "acme",
        slug: "intro",
        branding: { theme: "dark", brandColor: "#111111", darkBrandColor: "#eeeeee" },
      },
    });
  });

  it("passes hosts through for a public team", async () => {
    const result = await getServerSideProps(ctx({ slug: "acme", type: "intro" }));

    expect(result).toHaveProperty("props.eventData.subsetOfHosts.length", 1);
  });

  it("forwards an undefined viewer id and passes the (already masked) host list through for an anonymous viewer of a private team", async () => {
    getPublicSummary.mockResolvedValue({ ...team, isPrivate: true });
    getPublicEvent.mockResolvedValue(event({ hosts: [], subsetOfHosts: [] }));

    const result = await getServerSideProps(ctx({ slug: "acme", type: "intro" }));

    expect(getPublicEvent).toHaveBeenCalledWith(expect.anything(), undefined);
    expect(result).toMatchObject({ props: { isTeamEvent: true, eventData: { subsetOfHosts: [] } } });
  });

  it("forwards the viewer id so an accepted member of a private team keeps the host list", async () => {
    getServerSession.mockResolvedValue({ user: { id: 42 } });
    getPublicSummary.mockResolvedValue({ ...team, isPrivate: true });

    const result = await getServerSideProps(ctx({ slug: "acme", type: "intro" }));

    expect(getPublicEvent).toHaveBeenCalledWith(expect.anything(), 42);
    expect(result).toHaveProperty("props.eventData.subsetOfHosts.length", 1);
  });

  it("returns notFound and never loads the event when the team is unknown, sub-team, org or reserved", async () => {
    getPublicSummary.mockResolvedValue(null);

    expect(await getServerSideProps(ctx({ slug: "settings", type: "intro" }))).toEqual({ notFound: true });
    expect(getPublicEvent).not.toHaveBeenCalled();
  });

  it.each([
    ["no such event", null],
    ["hidden event type", event({ hidden: true })],
    ["managed event type", event({ schedulingType: "MANAGED" })],
    ["event of a different team", event({ teamId: 8 })],
    ["personal event (no teamId)", event({ teamId: null })],
  ])("returns notFound for %s", async (_label, eventData) => {
    getPublicEvent.mockResolvedValue(eventData);

    expect(await getServerSideProps(ctx({ slug: "acme", type: "intro" }))).toEqual({ notFound: true });
  });

  it("returns notFound for missing params", async () => {
    expect(await getServerSideProps(ctx(undefined))).toEqual({ notFound: true });
  });
});
