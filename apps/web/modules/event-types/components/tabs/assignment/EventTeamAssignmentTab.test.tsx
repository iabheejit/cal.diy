import type { FormValues } from "@calcom/features/eventtypes/lib/types";
import { SchedulingType } from "@calcom/prisma/enums";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { type DefaultValues, FormProvider, useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import type { AssignmentMember } from "./assignmentHosts";
import EventTeamAssignmentTab from "./EventTeamAssignmentTab";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/event-types/1",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => key }),
}));
vi.mock("@formkit/auto-animate/react", () => ({ useAutoAnimate: () => [vi.fn()] }));
vi.mock("@calcom/atoms/hooks/useIsPlatform", () => ({ useIsPlatform: () => false }));
vi.mock("@calcom/features/eventtypes/components/dialogs/HostEditDialogs", () => ({
  PriorityDialog: () => null,
  WeightDialog: () => null,
}));

const members: AssignmentMember[] = [
  { id: 1, name: "Alice", email: "alice@example.com", avatar: "", defaultScheduleId: 11 },
  { id: 2, name: "Bob", email: "bob@example.com", avatar: "", defaultScheduleId: null },
  { id: 3, name: null, email: "carol@example.com", avatar: "", defaultScheduleId: null },
];

type Host = FormValues["hosts"][number];
const host = (userId: number, isFixed: boolean): Host => ({
  userId,
  isFixed,
  priority: 2,
  weight: 100,
  groupId: null,
  scheduleId: null,
});

let formRef: ReturnType<typeof useForm<FormValues>>;

const renderTab = (defaults: DefaultValues<FormValues>) => {
  const Wrapper = () => {
    const form = useForm<FormValues>({
      defaultValues: {
        hosts: [],
        schedulingType: SchedulingType.ROUND_ROBIN,
        assignAllTeamMembers: false,
        isRRWeightsEnabled: false,
        rescheduleWithSameRoundRobinHost: false,
        ...defaults,
      },
    });
    formRef = form;
    return (
      <TooltipProvider>
        <FormProvider {...form}>
          <EventTeamAssignmentTab orgId={null} teamMembers={members} team={null} />
        </FormProvider>
      </TooltipProvider>
    );
  };
  return render(<Wrapper />);
};

const openAndPick = (container: HTMLElement, label: string) => {
  const input = within(container).getByRole("combobox");
  fireEvent.focus(input);
  fireEvent.keyDown(input, { key: "ArrowDown", keyCode: 40 });
  fireEvent.click(screen.getByText(label));
};

const optionLabels = (container: HTMLElement) => {
  const input = within(container).getByRole("combobox");
  fireEvent.focus(input);
  fireEvent.keyDown(input, { key: "ArrowDown", keyCode: 40 });
  return screen.queryAllByRole("option").map((el) => el.textContent);
};

describe("EventTeamAssignmentTab", () => {
  it("offers Collective and Round robin but never Managed", () => {
    renderTab({});
    expect(screen.getByTestId("scheduling-type-COLLECTIVE")).toBeInTheDocument();
    expect(screen.getByTestId("scheduling-type-ROUND_ROBIN")).toBeChecked();
    expect(screen.queryByTestId("scheduling-type-MANAGED")).not.toBeInTheDocument();
    expect(screen.queryByText("managed_event")).not.toBeInTheDocument();
  });

  it("shows a read-only note for a MANAGED event", () => {
    renderTab({ schedulingType: SchedulingType.MANAGED });
    expect(screen.getByTestId("managed-assignment-note")).toBeInTheDocument();
    expect(screen.queryByTestId("scheduling-type-COLLECTIVE")).not.toBeInTheDocument();
  });

  it("switching to Collective marks every host fixed and dirties the field", () => {
    renderTab({ hosts: [host(1, false), host(2, true)] });
    fireEvent.click(screen.getByTestId("scheduling-type-COLLECTIVE"));

    expect(formRef.getValues("schedulingType")).toBe(SchedulingType.COLLECTIVE);
    expect(formRef.getValues("hosts").every((h) => h.isFixed)).toBe(true);
    expect(formRef.formState.dirtyFields.schedulingType).toBe(true);
    expect(screen.getByTestId("collective-hosts")).toBeInTheDocument();
    expect(screen.queryByTestId("round-robin-hosts")).not.toBeInTheDocument();
  });

  it("assign-all toggle fills hosts with every member and hides the picker", () => {
    renderTab({ hosts: [{ ...host(2, false), priority: 4 }] });
    fireEvent.click(screen.getByTestId("assign-all-team-members-toggle"));

    const hosts = formRef.getValues("hosts");
    expect(hosts.map((h) => h.userId).sort()).toEqual([1, 2, 3]);
    expect(hosts.find((h) => h.userId === 2)?.priority).toBe(4);
    expect(hosts.find((h) => h.userId === 1)).toMatchObject({ priority: 2, weight: 100, scheduleId: 11 });
    expect(formRef.getValues("assignAllTeamMembers")).toBe(true);
    expect(screen.queryByTestId("fixed-hosts")).not.toBeInTheDocument();
    expect(screen.queryByTestId("round-robin-hosts")).not.toBeInTheDocument();
  });

  it("keeps the current hosts when assign-all is turned off", () => {
    renderTab({ assignAllTeamMembers: true, hosts: [host(1, false), host(2, false)] });
    expect(screen.queryByTestId("round-robin-hosts")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("assign-all-team-members-toggle"));

    expect(formRef.getValues("hosts")).toHaveLength(2);
    expect(screen.getByTestId("round-robin-hosts")).toBeInTheDocument();
  });

  it("round robin shows fixed and round-robin lists plus the weights toggle", () => {
    renderTab({ hosts: [host(1, true), host(2, false)] });
    const fixed = screen.getByTestId("fixed-hosts");
    const rr = screen.getByTestId("round-robin-hosts");
    expect(within(fixed).getAllByText("Alice").length).toBeGreaterThan(0);
    expect(within(rr).getAllByText("Bob").length).toBeGreaterThan(0);
    expect(screen.getByTestId("enable-weights-toggle")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("enable-weights-toggle"));
    expect(formRef.getValues("isRRWeightsEnabled")).toBe(true);
    expect(within(rr).getByText("100%")).toBeInTheDocument();
  });

  it("a member added to one list disappears from the other list's options", () => {
    renderTab({ hosts: [host(1, true)] });
    const rr = screen.getByTestId("round-robin-hosts");
    expect(optionLabels(rr)).not.toContain("Alice");

    openAndPick(rr, "Bob");
    const hosts = formRef.getValues("hosts");
    expect(hosts.find((h) => h.userId === 2)?.isFixed).toBe(false);
    expect(hosts.find((h) => h.userId === 1)?.isFixed).toBe(true);

    const fixed = screen.getByTestId("fixed-hosts");
    expect(optionLabels(fixed)).not.toContain("Bob");
  });

  // Open gap (Kavitha audit M3, AC3): PriorityDialog is mocked to null above, so the priority control
  // has no RTL coverage. Unskip once the dialog is rendered (or driven) in this harness.
  it.skip("priority: a round-robin host keeps its stored priority and the control is rendered", () => {
    renderTab({ hosts: [host(1, true), host(2, false)] });
    const rr = screen.getByTestId("round-robin-hosts");
    expect(formRef.getValues("hosts").find((h) => h.userId === 2)?.priority).toBe(2);
    expect(within(rr).getAllByText("Bob").length).toBeGreaterThan(0);
  });

  it("toggles rescheduleWithSameRoundRobinHost for round robin only", () => {
    renderTab({});
    fireEvent.click(screen.getByTestId("reschedule-same-rr-host-toggle"));
    expect(formRef.getValues("rescheduleWithSameRoundRobinHost")).toBe(true);

    fireEvent.click(screen.getByTestId("scheduling-type-COLLECTIVE"));
    expect(screen.queryByTestId("reschedule-same-rr-host-toggle")).not.toBeInTheDocument();
    expect(screen.queryByTestId("enable-weights-toggle")).not.toBeInTheDocument();
  });
});
