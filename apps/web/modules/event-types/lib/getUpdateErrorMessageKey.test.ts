import { describe, expect, it } from "vitest";
import { getUpdateErrorMessageKey } from "./getUpdateErrorMessageKey";

describe("getUpdateErrorMessageKey", () => {
  it.each([
    "team_event_type_requires_rr_or_collective",
    "host_not_team_member",
    "event_type_owner_cannot_change",
    "event_type_requires_google_calendar_error",
  ])("returns the key itself for the server rejection %s", (key) => {
    expect(getUpdateErrorMessageKey(key, "BAD_REQUEST")).toBe(key);
  });

  it("maps FORBIDDEN to the unauthorized update key", () => {
    expect(getUpdateErrorMessageKey("anything", "FORBIDDEN")).toBe("error_event_type_unauthorized_update");
  });

  it("prefers the specific rejection key over the FORBIDDEN mapping", () => {
    expect(getUpdateErrorMessageKey("event_type_owner_cannot_change", "FORBIDDEN")).toBe(
      "event_type_owner_cannot_change"
    );
  });

  it("returns null for other messages and codes", () => {
    expect(getUpdateErrorMessageKey("Something else", "BAD_REQUEST")).toBeNull();
    expect(getUpdateErrorMessageKey("Something else", "UNAUTHORIZED")).toBeNull();
    expect(getUpdateErrorMessageKey("Something else")).toBeNull();
  });
});
