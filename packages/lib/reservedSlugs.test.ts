import { describe, expect, it } from "vitest";
import { isReservedTeamSlug, RESERVED_TEAM_SLUGS } from "./reservedSlugs";

describe("reservedSlugs", () => {
  it("contains every approved slug", () => {
    expect(RESERVED_TEAM_SLUGS).toEqual([
      "team",
      "teams",
      "apps",
      "settings",
      "api",
      "auth",
      "event-types",
      "availability",
      "bookings",
      "booking",
      "workflows",
      "insights",
      "d",
      "org",
      "signup",
      "login",
      "logout",
      "embed",
      "video",
      "success",
      "reschedule",
      "cancel",
      "404",
      "500",
      "admin",
      "public",
      "static",
      "_next",
    ]);
  });

  it("matches case-insensitively and only exactly", () => {
    expect(isReservedTeamSlug("Embed")).toBe(true);
    expect(isReservedTeamSlug("team-rocket")).toBe(false);
    expect(isReservedTeamSlug("")).toBe(false);
  });
});
