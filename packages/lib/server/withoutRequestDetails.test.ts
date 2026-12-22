import { describe, expect, it } from "vitest";
import { withoutRequestDetails } from "./withoutRequestDetails";

describe("withoutRequestDetails", () => {
  it("returns an error without a request unchanged, with its cause", () => {
    const error = new Error("outer", { cause: new Error("inner") });

    expect(withoutRequestDetails(error)).toBe(error);
  });

  it("keeps the name, message and stack of an error it cleans", () => {
    const error = Object.assign(new TypeError("failed"), { response: { data: "body" } });

    const result = withoutRequestDetails(error) as Error;

    expect(result).not.toHaveProperty("response");
    expect([result.name, result.message, result.stack]).toEqual(["TypeError", "failed", error.stack]);
  });

  it("does not follow a cause that points back to itself", () => {
    const error = new Error("loop");
    error.cause = error;

    expect(withoutRequestDetails(error)).toBe(error);
  });
});
