import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NewTeamButton } from "./NewTeamDialog";

const mocks = vi.hoisted(() => ({
  revalidate: vi.fn(() => Promise.resolve()),
  push: vi.fn(),
  mutate: vi.fn(),
  error: null as { message: string } | null,
  options: undefined as { onSuccess?: (team: { id: number }) => Promise<void> } | undefined,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => (key === "team_slug_reserved" ? "Reserved URL" : key) }),
}));
vi.mock("@calcom/features/components/controlled-dialog", () => ({
  Dialog: ({ children, open }: { children: React.ReactNode; open: boolean }) =>
    open ? <div>{children}</div> : null,
}));
vi.mock("@calcom/ui/components/dialog", () => ({
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogClose: () => null,
}));
vi.mock("@calcom/web/app/(use-page-wrapper)/(main-nav)/event-types/actions", () => ({
  revalidateEventTypesList: mocks.revalidate,
}));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({ viewer: { teams: { list: { invalidate: vi.fn() } } } }),
    viewer: {
      teams: {
        create: {
          useMutation: (options: { onSuccess?: (team: { id: number }) => Promise<void> }) => {
            mocks.options = options;
            return { mutate: mocks.mutate, isPending: false, error: mocks.error };
          },
        },
      },
    },
  },
}));

describe("NewTeamButton", () => {
  it("refreshes the event types list and opens the team after creation", async () => {
    render(<NewTeamButton />);
    fireEvent.click(screen.getByTestId("new-team-button"));
    await mocks.options?.onSuccess?.({ id: 5 });

    await waitFor(() => expect(mocks.revalidate).toHaveBeenCalledTimes(1));
    expect(mocks.push).toHaveBeenCalledWith("/settings/teams/5/profile");
  });

  it("passes the server error through t() so slug error keys are translated", () => {
    mocks.error = { message: "team_slug_reserved" };
    render(<NewTeamButton />);
    fireEvent.click(screen.getByTestId("new-team-button"));

    expect(screen.getByRole("alert")).toHaveTextContent("Reserved URL");
    mocks.error = null;
  });
});
