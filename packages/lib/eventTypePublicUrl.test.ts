import { describe, expect, it } from "vitest";
import { buildEventTypePublicUrl } from "./eventTypePublicUrl";

const bookerUrl = "https://cal.example.org";

describe("buildEventTypePublicUrl", () => {
  it("builds /team/<slug>/<event> for a root team event", () => {
    expect(
      buildEventTypePublicUrl({
        bookerUrl,
        team: { slug: "rein", parentId: null },
        username: "alice",
        eventSlug: "intro",
      })
    ).toBe("https://cal.example.org/team/rein/intro");
  });

  it("does not add the team prefix for a sub-team", () => {
    expect(
      buildEventTypePublicUrl({
        bookerUrl,
        team: { slug: "sub", parentId: 4 },
        username: null,
        eventSlug: "intro",
      })
    ).toBe("https://cal.example.org/sub/intro");
  });

  it("uses the username for a personal event", () => {
    expect(buildEventTypePublicUrl({ bookerUrl, team: null, username: "alice", eventSlug: "intro" })).toBe(
      "https://cal.example.org/alice/intro"
    );
  });
});
