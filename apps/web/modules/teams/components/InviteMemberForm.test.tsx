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
            return { mutate: vi.fn(), isPending: false, error: null };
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
});
