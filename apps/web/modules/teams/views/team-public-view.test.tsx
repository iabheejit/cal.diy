import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TeamPage, { type PageProps } from "./team-public-view";

vi.mock("@calcom/lib/hooks/useTheme", () => ({ default: vi.fn() }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({
    t: (key: string, vars?: { name?: string }) => (vars?.name ? `${vars.name} logo` : key),
  }),
}));

const baseTeam: PageProps["team"] = {
  id: 1,
  slug: "acme",
  name: "Acme",
  bio: "bio",
  logoUrl: "/api/avatar/00000000-0000-0000-0000-000000000000.png",
  theme: null,
  brandColor: null,
  darkBrandColor: null,
  isPrivate: false,
  membersVisible: true,
  members: [{ name: "Ann Member", username: "ann", avatarUrl: null }],
  eventTypes: [
    { id: 1, slug: "rr", title: "Round robin", description: null, length: 30, schedulingType: "ROUND_ROBIN" },
    { id: 2, slug: "all", title: "Collective", description: null, length: 45, schedulingType: "COLLECTIVE" },
  ],
};

const renderPage = (team: Partial<PageProps["team"]> = {}, safeBio = "<p>bio</p>") =>
  render(<TeamPage team={{ ...baseTeam, ...team }} safeBio={safeBio} markdownStrippedBio="bio" />);

describe("TeamPage", () => {
  it("links every event card to /team/<slug>/<type>", () => {
    renderPage();

    const hrefs = screen.getAllByTestId("event-type-link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/team/acme/rr", "/team/acme/all"]);
  });

  it("renders the logo with the team name alt text", () => {
    renderPage();

    expect(screen.getByAltText("Acme logo")).toHaveAttribute("src", baseTeam.logoUrl);
  });

  it("shows the member section when members are visible", () => {
    renderPage();

    expect(screen.getByTestId("team-members")).toBeInTheDocument();
    expect(screen.getByText("Ann Member")).toBeInTheDocument();
  });

  it("removes the member section from the DOM when members are hidden", () => {
    const { container } = renderPage({ membersVisible: false, members: [] });

    expect(screen.queryByTestId("team-members")).toBeNull();
    expect(container.textContent).not.toContain("Ann Member");
  });

  it("renders the empty state when the team has no visible events", () => {
    renderPage({ eventTypes: [] });

    expect(screen.queryAllByTestId("event-type-link")).toHaveLength(0);
    expect(screen.getByText("no_event_types")).toBeInTheDocument();
  });
});
