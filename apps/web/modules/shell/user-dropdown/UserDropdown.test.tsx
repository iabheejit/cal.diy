import { fireEvent, render } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HELP_URL, UserDropdown } from "./UserDropdown";

const mockUseSession = vi.fn();
vi.mock("next-auth/react", () => ({
  signOut: vi.fn(),
  useSession: () => mockUseSession(),
}));

vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({
    t: (key: string) => key,
  }),
}));

const mockUseMeQuery = vi.fn();
vi.mock("@calcom/trpc/react/hooks/useMeQuery", () => ({
  default: () => mockUseMeQuery(),
}));

vi.mock("@calcom/ui/components/avatar", () => ({
  Avatar: () => <div data-testid="avatar">Avatar</div>,
}));

const mockShowToast = vi.fn();
vi.mock("@calcom/ui/components/toast", () => ({
  showToast: (...args: unknown[]) => mockShowToast(...args),
}));

vi.mock("@coss/ui/components/menu", () => ({
  Menu: ({ children }: { children: React.ReactNode }) => <div data-testid="menu">{children}</div>,
  MenuTrigger: ({ children, render }: { children: React.ReactNode; render: React.ReactElement }) =>
    React.cloneElement(render, {}, children),
  MenuPopup: ({ children }: { children: React.ReactNode }) => <div data-testid="popup">{children}</div>,
  MenuItem: ({
    children,
    render,
    onClick,
  }: {
    children: React.ReactNode;
    render?: React.ReactElement;
    onClick?: () => void;
  }) =>
    render ? (
      React.cloneElement(render, {}, children)
    ) : (
      <button type="button" onClick={onClick}>
        {children}
      </button>
    ),
  MenuSeparator: () => <hr />,
}));

const signedInUser = { username: "testuser", name: "Test User", avatarUrl: null, avatar: null };

describe("UserDropdown", () => {
  const writeText = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseMeQuery.mockReturnValue({ data: signedInUser, isPending: false });
    mockUseSession.mockReturnValue({
      data: { user: { username: "testuser", orgAwareUsername: "org-testuser" } },
    });
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  });

  it("lists account, public page, help and sign out items in order", () => {
    const { getByTestId } = render(<UserDropdown />);

    const labels = Array.from(getByTestId("popup").children)
      .filter((child) => child.tagName !== "HR")
      .map((child) => child.textContent);

    expect(labels).toEqual([
      "my_profile",
      "my_settings",
      "out_of_office",
      "view_public_page",
      "copy_public_page_link",
      "help",
      "sign_out",
    ]);
  });

  it("links the public page with the org aware username", () => {
    const { getByText } = render(<UserDropdown />);

    const link = getByText("view_public_page").closest("a");

    expect(link?.getAttribute("href")).toMatch(/\/org-testuser$/);
    expect(link?.getAttribute("target")).toBe("_blank");
  });

  it("copies the public page link and confirms with a toast", () => {
    const { getByText } = render(<UserDropdown />);

    fireEvent.click(getByText("copy_public_page_link"));

    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/org-testuser$/));
    expect(mockShowToast).toHaveBeenCalledWith("link_copied", "success");
  });

  it("leaves out the public page items when there is no username", () => {
    mockUseSession.mockReturnValue({ data: { user: {} } });

    const { queryByText } = render(<UserDropdown />);

    expect(queryByText("view_public_page")).toBeNull();
    expect(queryByText("copy_public_page_link")).toBeNull();
  });

  it("opens the user guide from Help in a new tab", () => {
    const { getByText } = render(<UserDropdown />);

    const link = getByText("help").closest("a");

    expect(link?.getAttribute("href")).toBe(HELP_URL);
    expect(link?.getAttribute("target")).toBe("_blank");
  });

  it("returns null when user is not available and not pending", () => {
    mockUseMeQuery.mockReturnValue({ data: null, isPending: false });

    const { container } = render(<UserDropdown />);

    expect(container.firstChild).toBeNull();
  });

  it("renders the dropdown while the user is loading", () => {
    mockUseMeQuery.mockReturnValue({ data: null, isPending: true });

    const { getByTestId } = render(<UserDropdown />);

    expect(getByTestId("menu")).toBeInTheDocument();
  });
});
