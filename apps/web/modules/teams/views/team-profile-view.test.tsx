import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DangerZone, TeamProfileForm } from "./team-profile-view";

type UpdateOptions = { onSuccess: (savedTeam: { slug: string | null }) => Promise<void> | void };

const updateMutate = vi.fn();
const deleteMutate = vi.fn();
let deleteError: { message: string } | null = null;
let updateOptions: UpdateOptions | undefined;
let updateError: { message: string; data?: { zodError?: { fieldErrors: Record<string, string[]> } } } | null =
  null;

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/settings/teams",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => (key === "slug_taken" ? "URL taken" : key) }),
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
        delete: {
          useMutation: () => ({ mutate: deleteMutate, isPending: false, error: deleteError }),
        },
        update: {
          useMutation: (options: UpdateOptions) => {
            updateOptions = options;
            return { mutate: updateMutate, isPending: false, error: updateError };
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
  beforeEach(() => {
    updateMutate.mockClear();
    updateError = null;
    deleteError = null;
    deleteMutate.mockClear();
  });

  it("shows the slug the server stored after a save, not the one typed", async () => {
    render(<TeamProfileForm team={team} canEdit />);

    const slugInput = screen.getByLabelText("team_url");
    fireEvent.change(slugInput, { target: { value: "My Team!" } });
    fireEvent.click(screen.getByRole("button", { name: "update" }));
    expect(updateMutate).toHaveBeenCalledWith({ teamId: 5, slug: "my-team-" });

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

  it("slugifies the URL as the user types", () => {
    render(<TeamProfileForm team={team} canEdit />);
    fireEvent.change(screen.getByLabelText("team_url"), { target: { value: "Hello World" } });
    expect(screen.getByLabelText("team_url")).toHaveValue("hello-world");
  });

  it("blocks saving and shows a hint when the slug is empty", () => {
    render(<TeamProfileForm team={team} canEdit />);
    fireEvent.change(screen.getByLabelText("team_url"), { target: { value: "" } });
    expect(screen.getByText("team_url_required")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "update" })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText("team_name").closest("form") as HTMLFormElement);
    expect(updateMutate).not.toHaveBeenCalled();
  });

  it("lets a team with no stored slug save a rename", () => {
    render(<TeamProfileForm team={{ ...team, slug: null }} canEdit />);
    expect(screen.queryByText("team_url_required")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("team_name"), { target: { value: "Acme Inc" } });
    expect(screen.getByRole("button", { name: "update" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "update" }));
    expect(updateMutate).toHaveBeenCalledWith({ teamId: 5, name: "Acme Inc" });
  });

  it("validates colours and https logo on the client and blocks submit", () => {
    render(<TeamProfileForm team={team} canEdit />);
    fireEvent.change(screen.getByLabelText("brand_color"), { target: { value: "red" } });
    fireEvent.change(screen.getByLabelText("dark_brand_color"), { target: { value: "#12345" } });
    fireEvent.change(screen.getByLabelText("team_logo_url"), { target: { value: "http://x.com/a.png" } });
    expect(screen.getAllByText("invalid_hex_color")).toHaveLength(2);
    expect(screen.getByText("team_logo_url_https_error")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "update" })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText("team_name").closest("form") as HTMLFormElement);
    expect(updateMutate).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("brand_color"), { target: { value: "#AbCdEf" } });
    fireEvent.change(screen.getByLabelText("dark_brand_color"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("team_logo_url"), { target: { value: "https://x.com/a.png" } });
    expect(screen.queryByText("invalid_hex_color")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "update" })).toBeEnabled();
  });

  it("renders server field errors under the field instead of the generic message", () => {
    updateError = {
      message: "Invalid input",
      data: { zodError: { fieldErrors: { brandColor: ["Invalid colour"] } } },
    };
    render(<TeamProfileForm team={team} canEdit />);
    const brandColorField = screen.getByTestId("field-brandColor");
    expect(within(brandColorField).getByText("Invalid colour")).toBeInTheDocument();
    const darkField = screen.getByTestId("field-darkBrandColor");
    expect(within(darkField).queryByText("Invalid colour")).not.toBeInTheDocument();
    expect(screen.queryByText("Invalid input")).not.toBeInTheDocument();
  });

  it("keeps the generic message when field errors are only on fields the form does not render", () => {
    updateError = {
      message: "Invalid input",
      data: { zodError: { fieldErrors: { timeZone: ["Bad zone"] } } },
    };
    render(<TeamProfileForm team={team} canEdit />);
    expect(screen.getByText("Invalid input")).toBeInTheDocument();
  });

  it("translates a server error that is an i18n key", () => {
    updateError = { message: "slug_taken" };
    render(<TeamProfileForm team={team} canEdit />);
    expect(screen.getByText("URL taken")).toBeInTheDocument();
  });

  it("shows the generic message when there are no field errors", () => {
    updateError = { message: "Boom" };
    render(<TeamProfileForm team={team} canEdit />);
    expect(screen.getByText("Boom")).toBeInTheDocument();
  });

  it("sends only changed fields plus teamId", () => {
    render(<TeamProfileForm team={{ ...team, brandColor: "not-a-colour" }} canEdit />);
    fireEvent.change(screen.getByLabelText("team_name"), { target: { value: "Acme Inc" } });
    fireEvent.click(screen.getByRole("button", { name: "update" }));
    expect(updateMutate).toHaveBeenCalledWith({ teamId: 5, name: "Acme Inc" });
  });
});

describe("DangerZone", () => {
  it("shows the delete mutation error inside the confirmation dialog", () => {
    deleteError = { message: "Cannot delete this team" };
    render(<DangerZone team={team} />);
    fireEvent.click(screen.getByTestId("delete-team"));
    expect(screen.getByRole("alert")).toHaveTextContent("Cannot delete this team");
  });
});
