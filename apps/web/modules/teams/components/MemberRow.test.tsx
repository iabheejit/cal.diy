import { MembershipRole } from "@calcom/prisma/enums";
import { fireEvent, render, screen, within } from "@testing-library/react";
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
  useLocale: () => ({ t: (key: string) => key }),
}));

const { OWNER, ADMIN, MEMBER } = MembershipRole;

function renderRow(actorRole: MembershipRole, member: Partial<TeamMember>, isSelf = false) {
  const handlers = { onChangeRole: vi.fn(), onRemove: vi.fn(), onLeave: vi.fn() };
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

  it("leaves only after confirmation when the viewer leaves", () => {
    const { onLeave, onRemove } = renderRow(MEMBER, { role: MEMBER }, true);
    fireEvent.click(screen.getByRole("button", { name: "leave_team" }));
    expect(onLeave).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "leave_team" }));
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onRemove).not.toHaveBeenCalled();
  });
});
