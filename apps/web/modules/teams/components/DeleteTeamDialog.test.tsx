import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DeleteTeamDialog } from "./DeleteTeamDialog";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/teams",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({
    t: (key: string, opts?: { teamName?: string; interpolation?: { escapeValue?: boolean } }) => {
      if (!opts?.teamName) return key;
      const name =
        opts.interpolation?.escapeValue === false ? opts.teamName : opts.teamName.replace(/'/g, "&#39;");
      return `${key}: ${name}`;
    },
  }),
}));

describe("DeleteTeamDialog", () => {
  it("stays disabled until the exact team name is typed", () => {
    const onConfirm = vi.fn();
    render(<DeleteTeamDialog teamName="Acme Inc" isPending={false} onConfirm={onConfirm} />);

    fireEvent.click(screen.getByTestId("delete-team"));
    const confirm = screen.getByTestId("confirm-delete-team");
    const input = screen.getByRole("textbox");
    expect(confirm).toBeDisabled();

    fireEvent.change(input, { target: { value: "acme inc" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(input, { target: { value: "Acme Inc " } });
    expect(confirm).toBeDisabled();

    fireEvent.change(input, { target: { value: "Acme Inc" } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("shows the server error", () => {
    render(
      <DeleteTeamDialog
        teamName="Acme"
        isPending={false}
        error="Only owners can delete"
        onConfirm={vi.fn()}
      />
    );
    fireEvent.click(screen.getByTestId("delete-team"));
    expect(screen.getByRole("alert")).toHaveTextContent("Only owners can delete");
  });

  it("renders an apostrophe in the team name literally", () => {
    render(<DeleteTeamDialog teamName="O'Brien" isPending={false} onConfirm={vi.fn()} />);
    fireEvent.click(screen.getByTestId("delete-team"));
    expect(screen.getByText("type_team_name_to_confirm: O'Brien")).toBeInTheDocument();
  });
});
