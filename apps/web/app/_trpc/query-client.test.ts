import { TRPCClientError } from "@trpc/client";
import { describe, expect, it } from "vitest";
import { queryClient } from "./query-client";

// The App Router pages, the public booker included, run on this client and not on the one in packages/trpc/react.
function shouldRetry(failureCount: number, error: Error) {
  const retry = queryClient.getDefaultOptions().queries?.retry;
  if (typeof retry !== "function") throw new Error("expected a retry function");
  return retry(failureCount, error);
}

function trpcError(code: string) {
  return TRPCClientError.from({ error: { message: code, code: -32000, data: { code } } });
}

describe("App Router query client retries", () => {
  it.each(["BAD_REQUEST", "FORBIDDEN", "UNAUTHORIZED", "TOO_MANY_REQUESTS"])("does not retry %s", (code) => {
    expect(shouldRetry(0, trpcError(code))).toBe(false);
  });

  it("retries other failures up to three times", () => {
    expect(shouldRetry(0, trpcError("INTERNAL_SERVER_ERROR"))).toBe(true);
    expect(shouldRetry(2, new Error("network down"))).toBe(true);
    expect(shouldRetry(3, new Error("network down"))).toBe(false);
  });
});
