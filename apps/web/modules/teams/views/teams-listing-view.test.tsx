import { MembershipRole } from "@calcom/prisma/enums";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { TeamsListing } from "./teams-listing-view";

const acceptMutate = vi.fn();
const declineMutate = vi.fn();
const revalidateMock = vi.hoisted(() => vi.fn(() => Promise.resolve()));
const invalidateMock = vi.hoisted(() => vi.fn());
const mutationOptions = vi.hoisted(() => ({
  accept: undefined as { onSuccess?: () => void; onSettled?: () => void } | undefined,
  decline: undefined as { onSuccess?: () => void; onSettled?: () => void } | undefined,
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/teams",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => key }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@calcom/web/app/(use-page-wrapper)/(main-nav)/event-types/actions", () => ({
  revalidateEventTypesList: revalidateMock,
}));
vi.mock("@calcom/ui/components/toast", () => ({ showToast: vi.fn() }));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({ viewer: { teams: { list: { invalidate: invalidateMock } } } }),
    viewer: {
      teams: {
        acceptInvite: {
          useMutation: (options: { onSuccess?: () => void }) => {
            mutationOptions.accept = options;
            return { mutate: acceptMutate, isPending: false };
          },
        },
        declineInvite: {
          useMutation: (options: { onSuccess?: () => void }) => {
            mutationOptions.decline = options;
            return { mutate: declineMutate, isPending: false };
          },
        },
      },
    },
  },
}));

function team(id: number, name: string, role: MembershipRole, accepted: boolean) {
  return {
    id,
    name,
    slug: name.toLowerCase(),
    bio: null,
    logoUrl: null,
    brandColor: null,
    darkBrandColor: null,
    theme: null,
    timeZone: "UTC",
    weekStart: "Sunday",
    timeFormat: null,
    isPrivate: false,
    hideBookATeamMember: false,
    createdAt: new Date("2026-01-01"),
    role,
    accepted,
  };
}

describe("TeamsListing", () => {
  it("links accepted teams to their settings and wires accept/decline for invites", () => {
    render(
      <TeamsListing
        teams={[team(1, "Acme", MembershipRole.OWNER, true)]}
        pendingInvites={[
          { id: 2, name: "Globex", slug: "globex", logoUrl: null, role: MembershipRole.ADMIN },
        ]}
      />
    );

    expect(screen.getByText("Acme").closest("a")).toHaveAttribute("href", "/settings/teams/1/profile");
    expect(screen.getByText("Globex").closest("a")).toBeNull();

    fireEvent.click(screen.getByText("accept"));
    expect(acceptMutate).toHaveBeenCalledWith({ teamId: 2 });
    fireEvent.click(screen.getByText("decline"));
    expect(declineMutate).toHaveBeenCalledWith({ teamId: 2 });
  });

  it("refreshes the event types list once an invite is accepted or declined", () => {
    render(
      <TeamsListing
        teams={[]}
        pendingInvites={[
          { id: 2, name: "Globex", slug: "globex", logoUrl: null, role: MembershipRole.ADMIN },
        ]}
      />
    );
    mutationOptions.accept?.onSuccess?.();
    expect(revalidateMock).toHaveBeenCalledTimes(1);
    mutationOptions.decline?.onSuccess?.();
    expect(revalidateMock).toHaveBeenCalledTimes(2);
  });

  it("invalidates the teams list the invite banner reads once an invite is accepted or declined", () => {
    render(
      <TeamsListing
        teams={[]}
        pendingInvites={[
          { id: 2, name: "Globex", slug: "globex", logoUrl: null, role: MembershipRole.ADMIN },
        ]}
      />
    );
    invalidateMock.mockClear();
    mutationOptions.accept?.onSettled?.();
    expect(invalidateMock).toHaveBeenCalledTimes(1);
    mutationOptions.decline?.onSettled?.();
    expect(invalidateMock).toHaveBeenCalledTimes(2);
  });

  it("shows both empty states when there is nothing", () => {
    render(<TeamsListing teams={[]} pendingInvites={[]} />);
    expect(screen.getByText("no_teams")).toBeInTheDocument();
    expect(screen.getByText("pending_invites")).toBeInTheDocument();
    expect(screen.getByText("no_pending_invites")).toBeInTheDocument();
  });

  it("shows an empty state under Pending invites when there are none", () => {
    render(<TeamsListing teams={[team(1, "Acme", MembershipRole.OWNER, true)]} pendingInvites={[]} />);
    expect(screen.getByText("pending_invites")).toBeInTheDocument();
    expect(screen.getByText("no_pending_invites")).toBeInTheDocument();
  });
});
