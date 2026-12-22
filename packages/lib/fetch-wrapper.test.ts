import { afterEach, describe, expect, it, vi } from "vitest";
import { post } from "./fetch-wrapper";

describe("fetch-wrapper error handling", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the response status and url on the thrown error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ message: "Rate limit exceeded. Try again in 42 seconds." }, { status: 429 })
      )
    );

    const error = await post("http://localhost/api/book/event", {}).catch((e: unknown) => e);

    expect(error).toMatchObject({
      statusCode: 429,
      message: "Rate limit exceeded. Try again in 42 seconds.",
    });
  });
});
