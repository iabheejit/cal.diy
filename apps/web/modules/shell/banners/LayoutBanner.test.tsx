import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { type AllBannerProps, BannerContainer } from "./LayoutBanner";

vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({
    t: (key: string, options?: { count?: number }) =>
      options?.count === undefined ? key : `${key}:${options.count}`,
  }),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

// These banners pull in session and feature-flag hooks; they render nothing here, so only the invite banner is under test.
vi.mock("@calcom/web/modules/users/components/VerifyEmailBanner", () => ({ default: () => null }));
vi.mock("@calcom/web/modules/users/components/AdminPasswordBanner", () => ({ default: () => null }));
vi.mock("@calcom/web/modules/users/components/CalendarCredentialBanner", () => ({ default: () => null }));
vi.mock("@calcom/web/modules/users/components/InvalidAppCredentialsBanner", () => ({
  InvalidAppCredentialBanners: () => null,
}));

const noBanners: AllBannerProps = {
  verifyEmailBanner: false,
  adminPasswordBanner: null,
  calendarCredentialBanner: false,
  invalidAppCredentialBanners: [],
  teamInviteBanner: 0,
};

describe("BannerContainer", () => {
  it("renders the team invite banner linking to /teams when invites are pending", () => {
    render(<BannerContainer banners={{ ...noBanners, teamInviteBanner: 2 }} />);

    expect(screen.getAllByTestId("banner")).toHaveLength(1);
    expect(screen.getByText("team_invite_banner:2")).toBeInTheDocument();
    expect(screen.getByText("view_team_invites").closest("a")).toHaveAttribute("href", "/teams");
  });

  it("renders no banner when there are no pending invites", () => {
    render(<BannerContainer banners={noBanners} />);

    expect(screen.queryByTestId("banner")).not.toBeInTheDocument();
  });
});
