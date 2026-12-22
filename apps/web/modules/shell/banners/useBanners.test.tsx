import { TOP_BANNER_HEIGHT } from "@calcom/lib/constants";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AllBannerProps } from "./LayoutBanner";
import { useBanners, useBannersHeight } from "./useBanners";

const mocks = vi.hoisted(() => ({
  topBanners: vi.fn(),
  teamsList: vi.fn(),
  session: vi.fn(),
}));

vi.mock("next-auth/react", () => ({ useSession: () => mocks.session() }));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    viewer: {
      me: { getUserTopBanners: { useQuery: () => mocks.topBanners() } },
      teams: { list: { useQuery: (...args: unknown[]) => mocks.teamsList(...args) } },
    },
  },
}));

const emptyTopBanners = {
  verifyEmailBanner: false,
  calendarCredentialBanner: false,
  invalidAppCredentialBanners: [],
};

function banners(overrides: Partial<AllBannerProps>): AllBannerProps {
  return { ...emptyTopBanners, ...overrides } as AllBannerProps;
}

describe("useBanners team invites", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.session.mockReturnValue({ data: { user: { id: 1 } } });
    mocks.topBanners.mockReturnValue({ data: emptyTopBanners, isPending: false });
    mocks.teamsList.mockReturnValue({ data: 0 });
  });

  it("reads the teams list query and selects only the pending invite count", () => {
    renderHook(() => useBanners());
    const [input, options] = mocks.teamsList.mock.calls[0];
    expect(input).toBeUndefined();
    expect(options.enabled).toBe(true);
    expect(
      options.select({ teams: [{ id: 1 }, { id: 2 }], pendingInvites: [{ id: 3 }, { id: 4 }, { id: 5 }] })
    ).toBe(3);
  });

  it("does not run the query without a session", () => {
    mocks.session.mockReturnValue({ data: null });
    renderHook(() => useBanners());
    expect(mocks.teamsList.mock.calls[0][1].enabled).toBe(false);
  });

  it("adds no height with zero invites", () => {
    const { result } = renderHook(() => useBanners());
    expect(result.current.banners?.teamInviteBanner).toBe(0);
    expect(result.current.bannersHeight).toBe(0);
  });

  it("counts the banner once when invites are pending", () => {
    mocks.teamsList.mockReturnValue({ data: 4 });
    const { result } = renderHook(() => useBanners());
    expect(result.current.banners?.teamInviteBanner).toBe(4);
    expect(result.current.bannersHeight).toBe(TOP_BANNER_HEIGHT);
  });

  it("drops the banner when the list refetches without invites", () => {
    mocks.teamsList.mockReturnValue({ data: 1 });
    const { result, rerender } = renderHook(() => useBanners());
    expect(result.current.bannersHeight).toBe(TOP_BANNER_HEIGHT);

    mocks.teamsList.mockReturnValue({ data: 0 });
    rerender();
    expect(result.current.bannersHeight).toBe(0);
  });

  it("treats a failed or pending teams query as no invites", () => {
    mocks.teamsList.mockReturnValue({ data: undefined });
    const { result } = renderHook(() => useBanners());
    expect(result.current.banners?.teamInviteBanner).toBe(0);
  });
});

describe("useBannersHeight", () => {
  it("adds the invite banner to other active banners", () => {
    const { result } = renderHook(() =>
      useBannersHeight(banners({ verifyEmailBanner: true, teamInviteBanner: 2 }))
    );
    expect(result.current).toBe(2 * TOP_BANNER_HEIGHT);
  });
});
