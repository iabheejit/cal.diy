import { describe, expect, it } from "vitest";
import { getServerErrorKey } from "./getServerErrorKey";

describe("getServerErrorKey", () => {
  it("returns the key for the two contract messages", () => {
    expect(getServerErrorKey("team_event_type_requires_rr_or_collective")).toBe(
      "team_event_type_requires_rr_or_collective"
    );
    expect(getServerErrorKey("host_not_team_member")).toBe("host_not_team_member");
    expect(getServerErrorKey("event_type_owner_cannot_change")).toBe("event_type_owner_cannot_change");
    expect(getServerErrorKey("event_type_requires_google_calendar_error")).toBe(
      "event_type_requires_google_calendar_error"
    );
  });

  it("returns null for anything else", () => {
    expect(getServerErrorKey("URL Slug already exists for given user.")).toBeNull();
    expect(getServerErrorKey("BAD_REQUEST")).toBeNull();
    expect(getServerErrorKey("")).toBeNull();
  });
});
