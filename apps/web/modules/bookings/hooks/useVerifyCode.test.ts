import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useVerifyCode } from "./useVerifyCode";

type MutationOptions = { onError: (err: { message: string; data?: { code?: string } }) => void };

const mutationState = vi.hoisted(() => ({ options: null as unknown }));

vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => key }),
}));

vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    viewer: {
      auth: {
        verifyCodeUnAuthenticated: {
          useMutation: (options: unknown) => {
            mutationState.options = options;
            return { mutate: vi.fn() };
          },
        },
      },
    },
  },
}));

const failWith = (err: { message: string; data?: { code?: string } }) => {
  const { result } = renderHook(() => useVerifyCode({ onSuccess: vi.fn() }));
  act(() => {
    (mutationState.options as MutationOptions).onError(err);
  });
  return result;
};

describe("useVerifyCode error handling", () => {
  beforeEach(() => {
    mutationState.options = null;
  });

  it("shows the invalid code message for a wrong code", () => {
    const result = failWith({ message: "invalid_code", data: { code: "BAD_REQUEST" } });
    expect(result.current.error).toBe("code_provided_invalid");
  });

  it("shows a wait message when the visitor is rate limited", () => {
    const result = failWith({
      message: "Rate limit exceeded. Try again in 40 seconds.",
      data: { code: "TOO_MANY_REQUESTS" },
    });
    expect(result.current.error).toBe("too_many_verification_attempts");
    expect(result.current.isPending).toBe(false);
  });

  it("never fails silently on an unexpected error", () => {
    const result = failWith({ message: "boom" });
    expect(result.current.error).toBe("something_went_wrong");
  });
});
