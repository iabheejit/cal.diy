import { MembershipRole } from "@calcom/prisma/enums";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InviteMemberForm } from "./InviteMemberForm";

type InviteOptions = {
  onSuccess: (result: { status: string }) => Promise<void> | void;
};

const mocks = vi.hoisted(() => ({
  showToast: vi.fn(),
  invalidate: vi.fn(),
  latestOptions: null as unknown,
  error: null as { message: string } | null,
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/teams",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({
    t: (key: string, opts?: { email?: string; interpolation?: { escapeValue?: boolean } }) => {
      if (key === "team_invite_email_failed") return "translated failure";
      if (!opts?.email) return key;
      const email =
        opts.interpolation?.escapeValue === false ? opts.email : opts.email.replace(/'/g, "&#39;");
      return `${key}:${email}`;
    },
  }),
}));
vi.mock("@calcom/ui/components/toast", () => ({ showToast: mocks.showToast }));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({ viewer: { teams: { get: { invalidate: mocks.invalidate } } } }),
    viewer: {
      teams: {
        inviteMember: {
          useMutation: (options: unknown) => {
            mocks.latestOptions = options;
            return { mutate: vi.fn(), isPending: false, error: mocks.error };
          },
        },
      },
    },
  },
}));

describe("InviteMemberForm", () => {
  beforeEach(() => {
    mocks.showToast.mockReset();
    mocks.invalidate.mockReset();
    mocks.latestOptions = null;
    mocks.error = null;
  });

  it("labels the role select", () => {
    render(<InviteMemberForm teamId={7} actorRole={MembershipRole.OWNER} />);
    expect(screen.getByLabelText("role")).toBeInTheDocument();
    expect(screen.getByLabelText("email")).toBeInTheDocument();
  });

  it.each([
    ["invited_existing_user", "team_invite_sent_existing_user"],
    ["invited_new_user", "team_invite_sent_new_user"],
  ])("shows the email literally, without HTML escaping, in the %s toast", async (status, key) => {
    render(<InviteMemberForm teamId={7} actorRole={MembershipRole.OWNER} />);
    fireEvent.change(screen.getByLabelText("email"), { target: { value: "o'brien@example.com" } });

    await act(async () => {
      await (mocks.latestOptions as InviteOptions).onSuccess({ status });
    });

    expect(mocks.showToast).toHaveBeenCalledWith(`${key}:o'brien@example.com`, "success");
    expect(mocks.invalidate).toHaveBeenCalledWith({ teamId: 7 });
  });

  it("announces a failed send in words, keeps the address and shows no success toast", () => {
    const { rerender } = render(<InviteMemberForm teamId={7} actorRole={MembershipRole.OWNER} />);
    fireEvent.change(screen.getByLabelText("email"), { target: { value: "new@example.com" } });
    mocks.error = { message: "team_invite_email_failed" };
    rerender(<InviteMemberForm teamId={7} actorRole={MembershipRole.OWNER} />);

    expect(screen.getByRole("alert")).toHaveTextContent("translated failure");
    expect(screen.getByLabelText("email")).toHaveValue("new@example.com");
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it("shows a message that is not a translation key unchanged", () => {
    mocks.error = { message: "new@example.com is already a member of this team" };
    render(<InviteMemberForm teamId={7} actorRole={MembershipRole.OWNER} />);
    expect(screen.getByRole("alert")).toHaveTextContent("new@example.com is already a member of this team");
  });
});
