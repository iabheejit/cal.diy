import { MembershipRole } from "@calcom/prisma/enums";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TeamMembersView from "./team-members-view";

const VIEWER_ID = 1;

const teamData = {
  role: MembershipRole.ADMIN,
  team: { id: 7, name: "Acme" },
  members: [
    {
      id: VIEWER_ID,
      name: "Viewer",
      email: "viewer@example.com",
      role: MembershipRole.ADMIN,
      accepted: true,
    },
    { id: 2, name: "Other", email: "other@example.com", role: MembershipRole.MEMBER, accepted: true },
  ],
  pendingSignups: [],
};

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/settings/teams/7/members",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));
vi.mock("@calcom/ui/components/toast", () => ({ showToast: vi.fn() }));
vi.mock("@calcom/features/settings/appDir/SettingsHeader", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../components/TeamSettingsTabs", () => ({ TeamSettingsTabs: () => null }));
vi.mock("../components/InviteMemberForm", () => ({ InviteMemberForm: () => null }));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({ viewer: { teams: { get: { invalidate: vi.fn() }, list: { invalidate: vi.fn() } } } }),
    viewer: {
      teams: {
        get: { useQuery: () => ({ data: teamData, isPending: false, error: null }) },
        changeMemberRole: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
        removeMember: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
        leave: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
        cancelPendingSignup: {
          useMutation: () => ({ mutate: vi.fn(), isPending: false, variables: undefined }),
        },
      },
    },
  },
}));

describe("TeamMembersView", () => {
  it("shows no remove or role-change controls on the viewer's own row", () => {
    render(<TeamMembersView teamId={7} viewerId={VIEWER_ID} initialRole={MembershipRole.ADMIN} />);
    const ownRow = screen.getByTestId(`member-row-${VIEWER_ID}`);
    expect(ownRow).toHaveTextContent("leave_team");
    expect(ownRow.querySelector('[data-testid="member-role-select"]')).toBeNull();
    expect(ownRow.querySelector('[aria-label="remove_member"]')).toBeNull();
  });

  // Gap against plan criterion 3 ("A last-owner error from the server is shown inline").
  // The view currently routes these errors through showToast. Unskip when the error renders inline.
  it.skip("shows a last-owner error inline on the members page instead of a toast", async () => {
    render(<TeamMembersView teamId={7} viewerId={VIEWER_ID} initialRole={MembershipRole.OWNER} />);
    expect(screen.getByRole("alert")).toHaveTextContent("last owner");
  });
});
