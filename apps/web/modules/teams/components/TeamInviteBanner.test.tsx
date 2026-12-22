import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import TeamInviteBanner from "./TeamInviteBanner";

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

vi.mock("@calcom/ui/components/top-banner", () => ({
  TopBanner: ({ text, actions }: { text: string; actions?: ReactNode }) => (
    <div data-testid="banner">
      <span>{text}</span>
      {actions}
    </div>
  ),
}));

describe("TeamInviteBanner", () => {
  it("renders nothing when there are no pending invites", () => {
    const { container } = render(<TeamInviteBanner data={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders one banner for a single invite and links to /teams", () => {
    render(<TeamInviteBanner data={1} />);
    expect(screen.getAllByTestId("banner")).toHaveLength(1);
    expect(screen.getByText("team_invite_banner:1")).toBeInTheDocument();
    expect(screen.getByText("view_team_invites").closest("a")).toHaveAttribute("href", "/teams");
  });

  it("renders a single banner carrying the count for many invites", () => {
    render(<TeamInviteBanner data={3} />);
    expect(screen.getAllByTestId("banner")).toHaveLength(1);
    expect(screen.getByText("team_invite_banner:3")).toBeInTheDocument();
  });
});
