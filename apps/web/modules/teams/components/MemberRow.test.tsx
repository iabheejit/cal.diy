import { MembershipRole } from "@calcom/prisma/enums";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemberRow, type TeamMember } from "./MemberRow";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/teams",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({
    t: (key: string, opts?: { name?: string; interpolation?: { escapeValue?: boolean } }) => {
      if (!opts?.name) return key;
      const name = opts.interpolation?.escapeValue === false ? opts.name : opts.name.replace(/'/g, "&#39;");
      return `${key} ${name}`;
    },
  }),
}));

const { OWNER, ADMIN, MEMBER } = MembershipRole;

function renderRow(actorRole: MembershipRole, member: Partial<TeamMember>, isSelf = false) {
  const handlers = {
    onChangeRole: vi.fn(),
    onRemove: vi.fn().mockResolvedValue(undefined),
    onLeave: vi.fn().mockResolvedValue(undefined),
  };
  render(
    <ul>
      <MemberRow
        member={{ id: 7, name: "Sam", email: "sam@example.com", role: MEMBER, accepted: true, ...member }}
        actorRole={actorRole}
        isSelf={isSelf}
        isPending={false}
        {...handlers}
      />
    </ul>
  );
  return handlers;
}

describe("MemberRow", () => {
  it("only offers leave on the viewer's own row", () => {
    renderRow(OWNER, { role: OWNER }, true);
    expect(screen.getByText("leave_team")).toBeInTheDocument();
    expect(screen.queryByLabelText("remove_member")).not.toBeInTheDocument();
    expect(screen.queryByTestId("member-role-select")).not.toBeInTheDocument();
  });

  it("lets an owner change role and remove a member", () => {
    renderRow(OWNER, { role: ADMIN });
    expect(screen.getByTestId("member-role-select")).toBeInTheDocument();
    expect(screen.getByLabelText("remove_member")).toBeInTheDocument();
    expect(screen.queryByText("leave_team")).not.toBeInTheDocument();
  });

  it("gives an admin no controls over another admin", () => {
    renderRow(ADMIN, { role: ADMIN });
    expect(screen.queryByTestId("member-role-select")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("remove_member")).not.toBeInTheDocument();
    expect(screen.getByText("admin")).toBeInTheDocument();
  });

  it("gives a member no controls and marks pending rows", () => {
    renderRow(MEMBER, { role: MEMBER, accepted: false });
    expect(screen.queryByLabelText("remove_member")).not.toBeInTheDocument();
    expect(screen.getByText("pending")).toBeInTheDocument();
  });

  it("removes only after confirmation", () => {
    const { onRemove, onLeave } = renderRow(OWNER, { role: MEMBER });
    fireEvent.click(screen.getByLabelText("remove_member"));
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "remove_member" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onLeave).not.toHaveBeenCalled();
  });

  it("labels the role select with the member name, rendered literally", () => {
    renderRow(OWNER, { role: ADMIN, name: "O'Brien" });
    expect(screen.getByLabelText("change_role_for O'Brien")).toBeInTheDocument();
  });

  it("keeps the dialog open and shows the server error inline when removal fails", async () => {
    const { onRemove } = renderRow(OWNER, { role: MEMBER });
    onRemove.mockRejectedValueOnce(new Error("Cannot remove the last owner"));
    fireEvent.click(screen.getByLabelText("remove_member"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "remove_member" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot remove the last owner");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("closes the dialog on success", async () => {
    renderRow(OWNER, { role: MEMBER });
    fireEvent.click(screen.getByLabelText("remove_member"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "remove_member" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("leaves only after confirmation when the viewer leaves", () => {
    const { onLeave, onRemove } = renderRow(MEMBER, { role: MEMBER }, true);
    fireEvent.click(screen.getByRole("button", { name: "leave_team" }));
    expect(onLeave).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "leave_team" }));
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onRemove).not.toHaveBeenCalled();
  });
});
