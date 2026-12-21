import { MembershipRole } from "@calcom/prisma/enums";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TeamMembersView from "./team-members-view";

const VIEWER_ID = 1;

const mocks = vi.hoisted(() => ({
  leaveMutateAsync: vi.fn(),
  changeRoleError: null as { message: string } | null,
}));

const teamData = {
  role: MembershipRole.ADMIN as MembershipRole,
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
        changeMemberRole: {
          useMutation: () => ({
            mutate: vi.fn(),
            isPending: false,
            error: mocks.changeRoleError,
            variables: { memberUserId: 2 },
          }),
        },
        removeMember: { useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }) },
        leave: {
          useMutation: () => ({ mutate: vi.fn(), mutateAsync: mocks.leaveMutateAsync, isPending: false }),
        },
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

  it("shows a last-owner error inline inside the leave dialog and keeps it open", async () => {
    teamData.role = MembershipRole.OWNER;
    teamData.members[0].role = MembershipRole.OWNER;
    mocks.leaveMutateAsync.mockRejectedValue(new Error("You are the last owner"));
    render(<TeamMembersView teamId={7} viewerId={VIEWER_ID} initialRole={MembershipRole.OWNER} />);

    fireEvent.click(screen.getByRole("button", { name: "leave_team" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "leave_team" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("You are the last owner"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("shows a role-change error persistently on the affected row", () => {
    mocks.changeRoleError = { message: "Cannot demote the last owner" };
    teamData.role = MembershipRole.OWNER;
    render(<TeamMembersView teamId={7} viewerId={VIEWER_ID} initialRole={MembershipRole.OWNER} />);
    expect(within(screen.getByTestId("member-row-2")).getByRole("alert")).toHaveTextContent(
      "Cannot demote the last owner"
    );
    expect(within(screen.getByTestId(`member-row-${VIEWER_ID}`)).queryByRole("alert")).toBeNull();
    mocks.changeRoleError = null;
  });
});
