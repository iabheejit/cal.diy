import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TeamProfileForm } from "./team-profile-view";

type UpdateOptions = { onSuccess: (savedTeam: { slug: string | null }) => Promise<void> | void };

const updateMutate = vi.fn();
let updateOptions: UpdateOptions | undefined;

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/settings/teams",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => key }),
}));
vi.mock("@calcom/ui/components/toast", () => ({ showToast: vi.fn() }));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({
      viewer: {
        teams: {
          get: { invalidate: vi.fn() },
          list: { invalidate: vi.fn() },
        },
      },
    }),
    viewer: {
      teams: {
        update: {
          useMutation: (options: UpdateOptions) => {
            updateOptions = options;
            return { mutate: updateMutate, isPending: false, error: null };
          },
        },
      },
    },
  },
}));

const team = {
  id: 5,
  name: "Acme",
  slug: "acme",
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
};

describe("TeamProfileForm", () => {
  it("shows the slug the server stored after a save, not the one typed", async () => {
    render(<TeamProfileForm team={team} canEdit />);

    const slugInput = screen.getByLabelText("team_url");
    fireEvent.change(slugInput, { target: { value: "My Team!" } });
    fireEvent.click(screen.getByRole("button", { name: "update" }));
    expect(updateMutate).toHaveBeenCalledWith(expect.objectContaining({ teamId: 5, slug: "My Team!" }));

    await act(async () => {
      await updateOptions?.onSuccess({ slug: "my-team" });
    });
    expect(screen.getByLabelText("team_url")).toHaveValue("my-team");
  });

  it("disables every field for a member", () => {
    render(<TeamProfileForm team={team} canEdit={false} />);
    expect(screen.getByLabelText("team_name")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "update" })).not.toBeInTheDocument();
  });
});
