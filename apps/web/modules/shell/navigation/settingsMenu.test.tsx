import { UserPermissionRole } from "@calcom/prisma/enums";
import { render } from "@testing-library/react";
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import SettingsLayoutAppDirClient from "../../../app/(use-page-wrapper)/settings/(settings-layout)/SettingsLayoutAppDirClient";

const mockRole = vi.fn<() => string>();
const mockPathname = vi.fn(() => "/settings/my-account/profile");

vi.mock("@calcom/lib/hooks/useCompatSearchParams", () => ({ useCompatSearchParams: () => null }));

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { user: { role: mockRole() } } }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname(),
  useRouter: () => ({ back: vi.fn() }),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} aria-current={props["aria-current"]}>
      {children}
    </a>
  ),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: (key: string) => key }) }));
vi.mock("@calcom/lib/hooks/useIsStandalone", () => ({ useIsStandalone: () => false }));
vi.mock("@calcom/lib/getAvatarUrl", () => ({ getUserAvatarUrl: () => "" }));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    viewer: {
      me: { get: { useQuery: () => ({ data: undefined }) } },
      teams: { list: { useQuery: () => ({ data: undefined }) } },
    },
  },
}));
vi.mock("@calcom/ui/components/badge", () => ({ Badge: () => null }));
vi.mock("@calcom/ui/components/button", () => ({ Button: () => null }));
vi.mock("@calcom/ui/components/errorBoundary", () => ({
  ErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@calcom/ui/components/icon", () => ({ Icon: () => null }));
vi.mock("@calcom/ui/components/skeleton", () => ({
  Skeleton: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}));
vi.mock("@calcom/ui/components/navigation", async () => ({
  VerticalTabItem: (await import("../../../../../packages/ui/components/navigation/tabs/VerticalTabItem"))
    .default,
}));
vi.mock("@calcom/web/modules/shell/Shell", () => ({
  default: ({ SidebarContainer }: { SidebarContainer: React.ReactNode }) => <>{SidebarContainer}</>,
}));

const renderMenuLinks = (role: string) => {
  mockRole.mockReturnValue(role);
  const { container } = render(<SettingsLayoutAppDirClient>content</SettingsLayoutAppDirClient>);
  return Array.from(container.querySelectorAll("a"), (link) => link.getAttribute("href"));
};

describe("settings menu", () => {
  it("lists the apps pages after security for everyone", () => {
    const links = renderMenuLinks(UserPermissionRole.USER);

    const appStore = links.indexOf("/apps");
    expect(appStore).toBeGreaterThan(links.indexOf("/settings/security/password"));
    expect(links[appStore + 1]).toBe("/apps/installed/calendar");
  });

  it("leaves calendars and video to the Connections page", () => {
    const links = renderMenuLinks(UserPermissionRole.USER);

    expect(links).not.toContain("/settings/my-account/calendars");
    expect(links).not.toContain("/settings/my-account/conferencing");
  });

  it("hides the developer and admin groups from non-admins", () => {
    const links = renderMenuLinks(UserPermissionRole.USER);

    expect(links.some((href) => href?.startsWith("/settings/developer"))).toBe(false);
    expect(links.some((href) => href?.startsWith("/settings/admin"))).toBe(false);
  });

  it("shows the developer group to instance admins", () => {
    const links = renderMenuLinks(UserPermissionRole.ADMIN);

    expect(links).toEqual(
      expect.arrayContaining(["/settings/developer/webhooks", "/settings/developer/api-keys"])
    );
  });

  it("marks only the admin apps link as current on an admin apps page", () => {
    mockRole.mockReturnValue(UserPermissionRole.ADMIN);
    mockPathname.mockReturnValue("/settings/admin/apps/calendar");
    const { container } = render(<SettingsLayoutAppDirClient>content</SettingsLayoutAppDirClient>);
    const current = Array.from(container.querySelectorAll("a[aria-current='page']"), (link) =>
      link.getAttribute("href")
    );

    expect(current).toEqual(["/settings/admin/apps/calendar"]);
  });
});
