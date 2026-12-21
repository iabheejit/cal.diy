import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCreateEventType } from "./useCreateEventType";

type MutationOptions = { onError: (err: { message: string; data?: { code: string } }) => void };
let captured: MutationOptions | undefined;

vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: (key: string) => `t:${key}` }) }));
vi.mock("@calcom/lib/hooks/useDebounce", () => ({ useDebounce: (value: string) => value }));
vi.mock("@calcom/atoms/hooks/event-types/private/useCreateEventTypeForm", () => ({
  useCreateEventTypeForm: () => ({ form: { reset: vi.fn() }, isManagedEventType: false }),
}));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({}),
    viewer: {
      eventTypesHeavy: {
        create: {
          useMutation: (options: MutationOptions) => {
            captured = options;
            return { mutate: vi.fn(), isPending: false };
          },
        },
      },
    },
  },
}));

const onError = vi.fn();

const fail = (message: string, code: string) => {
  renderHook(() => useCreateEventType(vi.fn(), onError));
  captured?.onError({ message, data: { code } });
  return onError.mock.calls.at(-1)?.[0];
};

describe("useCreateEventType error mapping", () => {
  beforeEach(() => {
    onError.mockClear();
  });

  it("translates a team scheduling type rejection instead of calling it a duplicate URL", () => {
    const message = fail("team_event_type_requires_rr_or_collective", "BAD_REQUEST");
    expect(message).toBe("BAD_REQUEST: t:team_event_type_requires_rr_or_collective");
  });

  it("maps a slug conflict to the duplicate URL message", () => {
    expect(fail("URL Slug already exists for given user.", "BAD_REQUEST")).toBe(
      "BAD_REQUEST: t:error_event_type_url_duplicate"
    );
  });

  it("does not relabel other bad requests as a duplicate URL", () => {
    expect(fail("Something else was wrong", "BAD_REQUEST")).toBe("Something else was wrong");
  });

  it("falls back to a generic message when a bad request has no usable message", () => {
    expect(fail("", "BAD_REQUEST")).toBe("BAD_REQUEST: t:unexpected_error_try_again");
    expect(fail("BAD_REQUEST", "BAD_REQUEST")).toBe("BAD_REQUEST: t:unexpected_error_try_again");
    expect(fail("   ", "BAD_REQUEST")).toBe("BAD_REQUEST: t:unexpected_error_try_again");
  });

  it("maps FORBIDDEN and UNAUTHORIZED to the unauthorized-create message", () => {
    expect(fail("nope", "FORBIDDEN")).toBe("FORBIDDEN: t:error_event_type_unauthorized_create");
    expect(fail("nope", "UNAUTHORIZED")).toBe("UNAUTHORIZED: t:error_event_type_unauthorized_create");
  });
});
