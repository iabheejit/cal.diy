import { describe, expect, it } from "vitest";
import { isRateLimitedError } from "./SlotsRateLimitedAlert";

describe("isRateLimitedError", () => {
  it("recognises a tRPC TOO_MANY_REQUESTS error", () => {
    expect(isRateLimitedError({ data: { code: "TOO_MANY_REQUESTS" } })).toBe(true);
  });

  it("recognises an HTTP 429 status", () => {
    expect(isRateLimitedError({ data: { httpStatus: 429 } })).toBe(true);
  });

  it.each([
    null,
    undefined,
    "429",
    {},
    { data: null },
    { data: { code: "NOT_FOUND", httpStatus: 404 } },
  ])("ignores %j", (value) => {
    expect(isRateLimitedError(value)).toBe(false);
  });
});
