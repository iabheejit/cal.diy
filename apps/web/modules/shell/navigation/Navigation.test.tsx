import { render } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isSettingsPath, useBottomNavItems } from "../useBottomNavItems";
import { getNavigationItems, Navigation } from "./Navigation";

const mockPathname = vi.fn<() => string>();

vi.mock("next/navigation", () => ({ usePathname: () => mockPathname() }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated" }) }));
vi.mock("@calcom/embed-core/embed-iframe", () => ({ useIsEmbed: () => false }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => key, isLocaleReady: true }),
}));
vi.mock("@calcom/lib/hooks/useMediaQuery", () => ({ default: () => false }));
vi.mock("@calcom/features/flags/context/provider", () => ({ useFlagMap: () => ({}) }));
vi.mock("@calcom/ui/components/tooltip", () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@calcom/ui/components/icon", () => ({ Icon: () => null }));
vi.mock("../../bookings/components/UnconfirmedBookingBadge", () => ({ default: () => null }));
vi.mock("../Kbar", () => ({ KBarTrigger: () => null }));

describe("main navigation", () => {
  beforeEach(() => {
    mockPathname.mockReturnValue("/event-types");
  });

  it("lists Events, Bookings, Availability and Teams in that order without sub menus", () => {
    const items = getNavigationItems();

    expect(items.map((item) => item.href)).toEqual([
      "/event-types",
      "/bookings/upcoming",
      "/availability",
      "/teams",
    ]);
    expect(items.map((item) => item.name)).toEqual([
      "event_types_page_title",
      "bookings",
      "availability",
      "teams",
    ]);
    expect(items.some((item) => item.child)).toBe(false);
  });

  it.each([
    ["/event-types/12", "event_types_page_title"],
    ["/bookings/past", "bookings"],
    ["/availability", "availability"],
    ["/teams/3", "teams"],
    ["/settings/teams/3/profile", "teams"],
  ])("marks only the matching item as current on %s", (pathname, name) => {
    mockPathname.mockReturnValue(pathname);
    const { container } = render(<Navigation />);

    const current = container.querySelectorAll("a[aria-current='page']");

    expect(current).toHaveLength(1);
    expect(current[0].getAttribute("data-test-id")).toBe(name);
  });

  it.each([
    "/settings/my-account/profile",
    "/apps",
    "/apps/installed/calendar",
  ])("highlights Settings and no main item on %s", (pathname) => {
    mockPathname.mockReturnValue(pathname);
    const { container } = render(<Navigation />);

    expect(container.querySelector("a[aria-current='page']")).toBeNull();
    expect(isSettingsPath(pathname)).toBe(true);
  });

  it.each([
    "/settings/teams",
    "/event-types",
    "/connections",
    null,
  ])("does not highlight Settings on %s", (pathname) => {
    expect(isSettingsPath(pathname)).toBe(false);
  });

  it("keeps Connections and Settings at the bottom of the sidebar", () => {
    let names: string[] = [];
    function Probe() {
      names = useBottomNavItems().map((item) => item.name);
      return null;
    }
    render(<Probe />);

    expect(names).toEqual(["connections", "settings"]);
  });
});
