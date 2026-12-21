import { MembershipRole } from "@calcom/prisma/enums";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TeamMembersView from "./team-members-view";

const VIEWER_ID = 1;

type TestMember = {
  id: number;
  name: string;
  email: string;
  role: MembershipRole;
  accepted: boolean;
};

type TestTeamData = {
  role: MembershipRole;
  team: { id: number; name: string };
  members: TestMember[];
  pendingSignups: { email: string; expires: string }[];
};

const mocks = vi.hoisted(() => ({
  leaveMutateAsync: vi.fn(),
  revalidate: vi.fn(() => Promise.resolve()),
  leaveOptions: undefined as { onSuccess?: () => Promise<void> } | undefined,
  changeRoleError: null as { message: string } | null,
  teamData: null as unknown,
  t: vi.fn((key: string) => key),
}));

const buildTeamData = (viewerRole: MembershipRole): TestTeamData => ({
  role: viewerRole,
  team: { id: 7, name: "Acme" },
  members: [
    {
      id: VIEWER_ID,
      name: "Viewer",
      email: "viewer@example.com",
      role: viewerRole,
      accepted: true,
    },
    { id: 2, name: "Other", email: "other@example.com", role: MembershipRole.MEMBER, accepted: true },
  ],
  pendingSignups: [],
});

const renderView = (viewerRole: MembershipRole) => {
  mocks.teamData = buildTeamData(viewerRole);
  return render(<TeamMembersView teamId={7} viewerId={VIEWER_ID} initialRole={viewerRole} />);
};

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/settings/teams/7/members",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: mocks.t, i18n: { language: "en" } }),
}));
vi.mock("@calcom/web/app/(use-page-wrapper)/(main-nav)/event-types/actions", () => ({
  revalidateEventTypesList: mocks.revalidate,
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
        get: { useQuery: () => ({ data: mocks.teamData, isPending: false, error: null }) },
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
          useMutation: (options: { onSuccess?: () => Promise<void> }) => {
            mocks.leaveOptions = options;
            return { mutate: vi.fn(), mutateAsync: mocks.leaveMutateAsync, isPending: false };
          },
        },
        cancelPendingSignup: {
          useMutation: () => ({ mutate: vi.fn(), isPending: false, variables: undefined }),
        },
      },
    },
  },
}));

describe("TeamMembersView", () => {
  beforeEach(() => {
    mocks.leaveMutateAsync.mockReset();
    mocks.changeRoleError = null;
    mocks.teamData = null;
    mocks.t.mockClear();
  });

  it("renders the invite expiry date without HTML-escaping it", () => {
    mocks.teamData = {
      ...buildTeamData(MembershipRole.ADMIN),
      pendingSignups: [{ email: "new@example.com", expires: "2027-01-05T00:00:00.000Z" }],
    };
    render(<TeamMembersView teamId={7} viewerId={VIEWER_ID} initialRole={MembershipRole.ADMIN} />);
    expect(mocks.t).toHaveBeenCalledWith(
      "invite_expires_on",
      expect.objectContaining({ interpolation: { escapeValue: false } })
    );
  });

  it("shows no remove or role-change controls on the viewer's own row", () => {
    renderView(MembershipRole.ADMIN);
    const ownRow = screen.getByTestId(`member-row-${VIEWER_ID}`);
    expect(ownRow).toHaveTextContent("leave_team");
    expect(ownRow.querySelector('[data-testid="member-role-select"]')).toBeNull();
    expect(ownRow.querySelector('[aria-label="remove_member"]')).toBeNull();
  });

  it("shows a last-owner error inline inside the leave dialog and keeps it open", async () => {
    mocks.leaveMutateAsync.mockRejectedValue(new Error("You are the last owner"));
    renderView(MembershipRole.OWNER);

    fireEvent.click(screen.getByRole("button", { name: "leave_team" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "leave_team" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("You are the last owner"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("refreshes the event types list after leaving a team", async () => {
    renderView(MembershipRole.OWNER);
    await mocks.leaveOptions?.onSuccess?.();
    expect(mocks.revalidate).toHaveBeenCalledTimes(1);
  });

  it("shows a role-change error persistently on the affected row", () => {
    mocks.changeRoleError = { message: "Cannot demote the last owner" };
    renderView(MembershipRole.OWNER);
    expect(within(screen.getByTestId("member-row-2")).getByRole("alert")).toHaveTextContent(
      "Cannot demote the last owner"
    );
    expect(within(screen.getByTestId(`member-row-${VIEWER_ID}`)).queryByRole("alert")).toBeNull();
  });
});
