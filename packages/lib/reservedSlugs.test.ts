import { describe, expect, it } from "vitest";
import {
  isReservedTeamSlug,
  isReservedTeamSlugOnWrite,
  RESERVED_TEAM_SLUGS,
  WRITE_ONLY_RESERVED_TEAM_SLUGS,
} from "./reservedSlugs";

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

  it("keeps the write-only words out of the list used to serve public pages", () => {
    for (const slug of WRITE_ONLY_RESERVED_TEAM_SLUGS) {
      expect(isReservedTeamSlug(slug)).toBe(false);
      expect(isReservedTeamSlugOnWrite(slug)).toBe(true);
    }
    expect(WRITE_ONLY_RESERVED_TEAM_SLUGS).toEqual([
      "forms",
      "routing",
      "docs",
      "pricing",
      "legal",
      "connections",
    ]);
  });

  it("also refuses everything in the shared list on write, case-insensitively", () => {
    expect(isReservedTeamSlugOnWrite("Settings")).toBe(true);
    expect(isReservedTeamSlugOnWrite("Docs")).toBe(true);
    expect(isReservedTeamSlugOnWrite("docs-team")).toBe(false);
  });
});
