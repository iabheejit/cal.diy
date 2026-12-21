import type { GetServerSidePropsContext } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getPublicProfile = vi.fn();

vi.mock("@calcom/features/teams/di/TeamPublicService.container", () => ({
  getTeamPublicService: () => ({ getPublicProfile }),
}));

import { getServerSideProps } from "./getServerSideProps";

const ctx = (params: Record<string, string> | undefined) =>
  ({ params }) as unknown as GetServerSidePropsContext;

const profile = {
  id: 1,
  slug: "acme",
  name: "Acme",
  bio: "We **build**",
  logoUrl: null,
  theme: null,
  brandColor: null,
  darkBrandColor: null,
  isPrivate: false,
  membersVisible: true,
  members: [],
  eventTypes: [],
};

describe("team/[slug] getServerSideProps", () => {
  beforeEach(() => getPublicProfile.mockReset());

  it.each([
    ["unknown, sub-team, org or reserved slug (service returns null)", { slug: "nope" }],
    ["missing slug param", undefined],
  ])("returns notFound for %s", async (_label, params) => {
    getPublicProfile.mockResolvedValue(null);

    expect(await getServerSideProps(ctx(params))).toEqual({ notFound: true });
  });

  it("returns props with sanitized bio html for a visible team", async () => {
    getPublicProfile.mockResolvedValue(profile);

    const result = await getServerSideProps(ctx({ slug: "acme" }));

    expect(getPublicProfile).toHaveBeenCalledWith({ slug: "acme" });
    expect(result).toMatchObject({
      props: { team: profile, safeBio: expect.stringContaining("<strong>build</strong>") },
    });
  });

  it("renders props (empty state) for a root team with zero visible events", async () => {
    getPublicProfile.mockResolvedValue({ ...profile, eventTypes: [] });

    const result = await getServerSideProps(ctx({ slug: "acme" }));

    expect(result).toHaveProperty("props.team.eventTypes", []);
    expect(result).not.toHaveProperty("notFound");
  });
});
