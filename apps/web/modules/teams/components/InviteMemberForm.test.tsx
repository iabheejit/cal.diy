import { MembershipRole } from "@calcom/prisma/enums";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InviteMemberForm } from "./InviteMemberForm";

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
vi.mock("@calcom/ui/components/toast", () => ({ showToast: vi.fn() }));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({ viewer: { teams: { get: { invalidate: vi.fn() } } } }),
    viewer: {
      teams: {
        inviteMember: { useMutation: () => ({ mutate: vi.fn(), isPending: false, error: null }) },
      },
    },
  },
}));

describe("InviteMemberForm", () => {
  it("labels the role select", () => {
    render(<InviteMemberForm teamId={7} actorRole={MembershipRole.OWNER} />);
    expect(screen.getByLabelText("role")).toBeInTheDocument();
    expect(screen.getByLabelText("email")).toBeInTheDocument();
  });
});
