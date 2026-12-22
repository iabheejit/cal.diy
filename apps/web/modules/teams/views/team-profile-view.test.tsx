import { showToast } from "@calcom/ui/components/toast";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DangerZone, TeamProfileForm } from "./team-profile-view";

type UpdateOptions = { onSuccess: (savedTeam: { slug: string | null }) => Promise<void> | void };

const updateMutate = vi.fn();
const removeLogoMutate = vi.fn();
let removeLogoOptions: { onError?: (e: { message: string }) => void } | undefined;
const deleteMutate = vi.fn();
let deleteError: { message: string } | null = null;
let uploadOptions: { onSuccess: () => Promise<void> | void } | undefined;
const uploadMutate = vi.fn();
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
        uploadLogo: {
          useMutation: (options: { onSuccess: () => Promise<void> | void }) => {
            uploadOptions = options;
            return { mutate: uploadMutate, isPending: false };
          },
        },
        removeLogo: {
          useMutation: (options: { onError?: (e: { message: string }) => void }) => {
            removeLogoOptions = options;
            return { mutate: removeLogoMutate, isPending: false };
          },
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
    removeLogoMutate.mockClear();
    vi.mocked(showToast).mockClear();
    uploadMutate.mockReset();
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

  describe("logo", () => {
    it("offers an image upload and no free-text logo URL field", () => {
      render(<TeamProfileForm team={team} canEdit />);
      expect(screen.queryByLabelText("team_logo_url")).not.toBeInTheDocument();
      expect(screen.queryByPlaceholderText("https://")).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId("open-upload-team-logo-dialog"));
      const fileInput = document.querySelector('input[type="file"]');
      expect(fileInput).toBeInTheDocument();
      expect(fileInput).toHaveAttribute("accept", "image/png,image/jpeg,image/webp");
    });

    function chooseFile(file: File) {
      fireEvent.click(screen.getByTestId("open-upload-team-logo-dialog"));
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      // fireEvent.input with files bypasses the accept attribute, like drag-and-drop or "all files" does.
      fireEvent.input(input, { target: { files: [file] } });
    }

    // The file is only ever read once it passes the type check, so a read is what opens the cropper.
    let readAsDataURL: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      readAsDataURL = vi.spyOn(FileReader.prototype, "readAsDataURL");
    });
    afterEach(() => {
      readAsDataURL.mockRestore();
    });

    it("refuses an SVG with a translated error, never reads it and sends nothing", async () => {
      render(<TeamProfileForm team={team} canEdit />);
      chooseFile(new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" }));
      expect(showToast).toHaveBeenCalledWith("team_logo_invalid_type", "error");
      expect(readAsDataURL).not.toHaveBeenCalled();
      expect(document.querySelector(".crop-container")).not.toBeInTheDocument();
      expect(uploadMutate).not.toHaveBeenCalled();
    });

    it("accepts a PNG and opens the cropper without an error", async () => {
      render(<TeamProfileForm team={team} canEdit />);
      chooseFile(new File([new Uint8Array([137, 80, 78, 71])], "logo.png", { type: "image/png" }));
      await waitFor(() => expect(document.querySelector(".crop-container")).toBeInTheDocument());
      expect(readAsDataURL).toHaveBeenCalledTimes(1);
      expect(showToast).not.toHaveBeenCalled();
    });

    describe("saving a cropped logo", () => {
      const OriginalImage = globalThis.Image;

      beforeEach(() => {
        class LoadingImage {
          naturalWidth = 100;
          naturalHeight = 100;
          private listeners: Record<string, (() => void)[]> = {};
          addEventListener(type: string, listener: () => void) {
            (this.listeners[type] ??= []).push(listener);
          }
          setAttribute() {}
          set src(_value: string) {
            queueMicrotask(() => this.listeners.load?.forEach((listener) => listener()));
          }
        }
        globalThis.Image = LoadingImage as unknown as typeof Image;
        // jsdom has no layout; the cropper only reports a crop area once it can measure the image and its frame.
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          right: 160,
          bottom: 160,
          width: 160,
          height: 160,
          toJSON: () => ({}),
        });
        vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(100);
        vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockReturnValue(100);
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
          drawImage: vi.fn(),
        } as unknown as CanvasRenderingContext2D);
        vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,CROPPED");
      });

      afterEach(() => {
        globalThis.Image = OriginalImage;
        vi.restoreAllMocks();
      });

      it("uploads once and shows the success toast exactly once", async () => {
        uploadMutate.mockImplementation(() => uploadOptions?.onSuccess());
        render(<TeamProfileForm team={team} canEdit />);
        chooseFile(new File([new Uint8Array([137, 80, 78, 71])], "logo.png", { type: "image/png" }));
        await waitFor(() => expect(document.querySelector(".crop-container")).toBeInTheDocument());
        fireEvent.load(document.querySelector(".crop-container img") as HTMLImageElement);

        fireEvent.click(screen.getByTestId("upload-team-logo"));

        await waitFor(() => expect(uploadMutate).toHaveBeenCalledTimes(1));
        expect(uploadMutate).toHaveBeenCalledWith({ teamId: 5, logo: "data:image/png;base64,CROPPED" });
        await waitFor(() => expect(showToast).toHaveBeenCalledWith("team_logo_updated", "success"));
        const successCalls = vi.mocked(showToast).mock.calls.filter(([, type]) => type === "success");
        expect(successCalls).toEqual([["team_logo_updated", "success"]]);
      });
    });

    it("hides the upload for read-only viewers", () => {
      render(<TeamProfileForm team={team} canEdit={false} />);
      expect(screen.queryByTestId("open-upload-team-logo-dialog")).not.toBeInTheDocument();
    });

    it("shows the stored logo and lets an editor remove it", () => {
      render(<TeamProfileForm team={{ ...team, logoUrl: "/api/avatar/abc.png" }} canEdit />);
      expect(screen.getByRole("img")).toHaveAttribute("src", "/api/avatar/abc.png");
      fireEvent.click(screen.getByRole("button", { name: "remove_logo" }));
      expect(removeLogoMutate).toHaveBeenCalledWith({ teamId: 5 });
      expect(updateMutate).not.toHaveBeenCalled();
    });

    it("shows a translated toast when removal fails", () => {
      render(<TeamProfileForm team={{ ...team, logoUrl: "/api/avatar/abc.png" }} canEdit />);
      removeLogoOptions?.onError?.({ message: "forbidden_error" });
      expect(showToast).toHaveBeenCalledWith("forbidden_error", "error");
    });

    it("does not send the logo through the profile save", () => {
      render(<TeamProfileForm team={{ ...team, logoUrl: "/api/avatar/abc.png" }} canEdit />);
      fireEvent.change(screen.getByLabelText("team_name"), { target: { value: "Acme Inc" } });
      fireEvent.click(screen.getByRole("button", { name: "update" }));
      expect(updateMutate).toHaveBeenCalledWith({ teamId: 5, name: "Acme Inc" });
      expect(uploadMutate).not.toHaveBeenCalled();
      expect(uploadOptions).toBeDefined();
    });
  });

  it("validates colours on the client and blocks submit", () => {
    render(<TeamProfileForm team={team} canEdit />);
    fireEvent.change(screen.getByLabelText("brand_color"), { target: { value: "red" } });
    fireEvent.change(screen.getByLabelText("dark_brand_color"), { target: { value: "#12345" } });
    expect(screen.getAllByText("invalid_hex_color")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "update" })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText("team_name").closest("form") as HTMLFormElement);
    expect(updateMutate).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("brand_color"), { target: { value: "#AbCdEf" } });
    fireEvent.change(screen.getByLabelText("dark_brand_color"), { target: { value: "" } });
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
