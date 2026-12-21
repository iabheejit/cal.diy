import type { EventTypeSetupProps, FormValues } from "@calcom/features/eventtypes/lib/types";
import { SchedulingType } from "@calcom/prisma/enums";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

const eventTypeForTeam = (teamId: number) =>
  ({ team: { id: teamId } }) as unknown as EventTypeSetupProps["eventType"];

const renderTab = (
  defaults: DefaultValues<FormValues>,
  { teamMembers = members, teamId }: { teamMembers?: AssignmentMember[]; teamId?: number } = {}
) => {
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
          <EventTeamAssignmentTab
            orgId={null}
            teamMembers={teamMembers}
            team={null}
            eventType={teamId ? eventTypeForTeam(teamId) : undefined}
          />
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

  it("priority: the control shows the stored priority and changing it updates the host in the form", async () => {
    renderTab({ hosts: [host(1, true), host(2, false)] });
    const rr = screen.getByTestId("round-robin-hosts");
    expect(formRef.getValues("hosts").find((h) => h.userId === 2)?.priority).toBe(2);
    fireEvent.click(within(rr).getByRole("button", { name: "medium" }));

    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: "ArrowDown", keyCode: 40 });
    fireEvent.click(await screen.findByRole("option", { name: "highest" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm" }));

    await waitFor(() => {
      expect(formRef.getValues("hosts").find((h) => h.userId === 2)?.priority).toBe(4);
    });
    expect(formRef.getValues("hosts").find((h) => h.userId === 2)?.isFixed).toBe(false);
    expect(formRef.getValues("hosts").find((h) => h.userId === 1)).toMatchObject({ isFixed: true });
  });

  it("labels each host picker with its heading", () => {
    renderTab({ hosts: [] });
    expect(screen.getByRole("combobox", { name: "fixed_hosts" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "round_robin_hosts" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "hosts" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("scheduling-type-COLLECTIVE"));
    expect(screen.getByRole("combobox", { name: "hosts" })).toBeInTheDocument();
  });

  it("names the scheduling type radio group", () => {
    renderTab({});
    expect(screen.getByRole("radiogroup", { name: "scheduling_type" })).toBeInTheDocument();
  });

  it("warns that the event is not bookable when there are no hosts", () => {
    renderTab({ hosts: [] });
    expect(screen.getByTestId("no-hosts-notice")).toHaveTextContent("no_hosts_assigned_event_not_bookable");
  });

  it("hides the no-hosts notice once a host exists or assign-all is on", () => {
    renderTab({ hosts: [host(1, false)] });
    expect(screen.queryByTestId("no-hosts-notice")).not.toBeInTheDocument();
    cleanup();
    renderTab({ hosts: [], assignAllTeamMembers: true });
    expect(screen.queryByTestId("no-hosts-notice")).not.toBeInTheDocument();
  });

  it("links to the team members settings when the team has no members to assign", () => {
    renderTab({ hosts: [] }, { teamMembers: [], teamId: 9 });
    expect(screen.getByTestId("no-team-members-hint")).toBeInTheDocument();
    expect(screen.getByTestId("invite-team-members-link")).toHaveAttribute(
      "href",
      "/settings/teams/9/members"
    );
  });

  it("shows no member hint when the team has members", () => {
    renderTab({ hosts: [] }, { teamId: 9 });
    expect(screen.queryByTestId("no-team-members-hint")).not.toBeInTheDocument();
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
