import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const useScheduleMock = vi.fn();

vi.mock("@calcom/web/modules/schedules/hooks/useSchedule", () => ({
  useSchedule: (args: unknown) => useScheduleMock(args),
}));
vi.mock("@calcom/features/bookings/Booker/BookerStoreProvider", () => ({
  useBookerStoreContext: () => [null, null, null, null],
}));
vi.mock("@calcom/features/bookings/Booker/hooks/useBookerTime", () => ({
  useBookerTime: () => ({ timezone: "Europe/London" }),
}));
vi.mock("@calcom/lib/hooks/useCompatSearchParams", () => ({
  useCompatSearchParams: () => new URLSearchParams(),
}));
vi.mock("@calcom/trpc/react", () => ({ trpc: {} }));

import { useScheduleForEvent } from "./useEvent";

describe("useScheduleForEvent", () => {
  beforeEach(() => {
    useScheduleMock.mockReset();
    useScheduleMock.mockReturnValue({ data: undefined, isPending: true, isError: false });
  });

  it("loads team slots through tRPC by default, since API v2 is not deployed", () => {
    renderHook(() => useScheduleForEvent({ username: "acme", eventSlug: "rr", isTeamEvent: true }));
    expect(useScheduleMock).toHaveBeenCalledWith(
      expect.objectContaining({ isTeamEvent: true, useApiV2: false })
    );
  });

  it("still uses API v2 when a caller opts in", () => {
    renderHook(() =>
      useScheduleForEvent({ username: "acme", eventSlug: "rr", isTeamEvent: true, useApiV2: true })
    );
    expect(useScheduleMock).toHaveBeenCalledWith(expect.objectContaining({ useApiV2: true }));
  });

  it("exposes the query error so the booker can tell a rate-limited visitor from an empty calendar", () => {
    const error = { data: { code: "TOO_MANY_REQUESTS" } };
    useScheduleMock.mockReturnValue({ data: undefined, isPending: false, isError: true, error });
    const { result } = renderHook(() => useScheduleForEvent({ username: "acme", eventSlug: "rr" }));
    expect(result.current.error).toBe(error);
  });
});
