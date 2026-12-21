import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { UseFormReturn } from "react-hook-form";
import { useForm } from "react-hook-form";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateEventTypeDialog, type ProfileOption } from "./CreateEventTypeDialog";
import { NewEventTypeButton } from "./EventTypeOwnerSelect";

afterEach(cleanup);

const mutate = vi.fn();
let queryData: Record<string, unknown> = {};
let capturedClearQueryParams: string[] | undefined;

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/event-types",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: (key: string) => key }) }));
vi.mock("@calcom/lib/hooks/useTypedQuery", () => ({ useTypedQuery: () => ({ data: queryData }) }));
vi.mock("@calcom/features/components/controlled-dialog", () => ({
  Dialog: ({
    children,
    clearQueryParamsOnClose,
  }: {
    children: React.ReactNode;
    clearQueryParamsOnClose?: string[];
  }) => {
    capturedClearQueryParams = clearQueryParamsOnClose;
    return <div>{children}</div>;
  },
}));
vi.mock("@calcom/ui/components/dialog", () => ({
  DialogContent: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <div>
      <h2>{title}</h2>
      {children}
    </div>
  ),
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogClose: () => null,
}));
vi.mock("@calcom/ui/components/toast", () => ({ showToast: vi.fn() }));
vi.mock("@calcom/trpc/react", () => ({ trpc: {} }));
vi.mock("@calcom/web/modules/event-types/hooks/useCreateEventType", async () => {
  const { zodResolver } = await import("@hookform/resolvers/zod");
  const { createEventTypeInput } = await import("@calcom/features/eventtypes/lib/schemas");
  return {
    useCreateEventType: () => {
      const form = useForm({ defaultValues: { length: 15 }, resolver: zodResolver(createEventTypeInput) });
      return { form, createMutation: { isPending: false, mutate }, isManagedEventType: false };
    },
  };
});
vi.mock("@calcom/features/eventtypes/components/CreateEventTypeForm", () => ({
  default: ({
    form,
    handleSubmit,
    SubmitButton,
    hideUrlPrefix,
  }: {
    hideUrlPrefix?: boolean;
    form: UseFormReturn<Record<string, unknown>>;
    handleSubmit: (values: Record<string, unknown>) => void;
    SubmitButton: (isPending: boolean) => React.ReactNode;
  }) => (
    <form onSubmit={form.handleSubmit(handleSubmit)} data-hide-url-prefix={String(!!hideUrlPrefix)}>
      <input data-testid="title" {...form.register("title")} />
      <input data-testid="slug" {...form.register("slug")} />
      {SubmitButton(false)}
    </form>
  ),
}));

const personal: ProfileOption = {
  teamId: undefined,
  label: "Me",
  image: "",
  membershipRole: undefined,
  slug: "me",
  permissions: { canCreateEventType: true },
};
const team: ProfileOption = {
  teamId: 7,
  label: "Acme",
  image: "",
  membershipRole: "ADMIN",
  slug: "team/acme",
  permissions: { canCreateEventType: true },
};

const fillAndSubmit = async () => {
  fireEvent.change(screen.getByTestId("title"), { target: { value: "Standup" } });
  fireEvent.change(screen.getByTestId("slug"), { target: { value: "standup" } });
  fireEvent.click(screen.getByRole("button", { name: "continue" }));
};

describe("NewEventTypeButton", () => {
  it("builds a team link when the only option is a team", () => {
    render(<NewEventTypeButton profileOptions={[team]} />);
    expect(screen.getByTestId("new-event-type")).toHaveAttribute(
      "href",
      "?dialog=new&eventPage=team/acme&teamId=7"
    );
  });

  it("lists personal and each team option linking with teamId", () => {
    render(<NewEventTypeButton profileOptions={[personal, team]} />);
    fireEvent.pointerDown(screen.getByTestId("new-event-type"), { button: 0, ctrlKey: false });
    fireEvent.keyDown(screen.getByTestId("new-event-type"), { key: "Enter" });

    expect(screen.getByTestId("new-event-type-personal")).toHaveAttribute("href", "?dialog=new&eventPage=me");
    expect(screen.getByTestId("new-event-type-team-7")).toHaveAttribute(
      "href",
      "?dialog=new&eventPage=team/acme&teamId=7"
    );
    expect(screen.getByText("Acme")).toBeInTheDocument();
  });

  it("shows a plus icon on the single-owner link", () => {
    const { container } = render(<NewEventTypeButton profileOptions={[personal]} />);
    expect(container.querySelector("svg, i")).not.toBeNull();
  });

  it("marks the multi-owner trigger as a menu with a plus and chevron icon", () => {
    render(<NewEventTypeButton profileOptions={[personal, team]} />);
    const trigger = screen.getByTestId("new-event-type");
    expect(trigger.querySelectorAll("svg").length).toBe(2);
  });

  it("gives menu item avatars an empty alt so the label is not read twice", () => {
    render(<NewEventTypeButton profileOptions={[personal, team]} />);
    fireEvent.pointerDown(screen.getByTestId("new-event-type"), { button: 0, ctrlKey: false });
    fireEvent.keyDown(screen.getByTestId("new-event-type"), { key: "Enter" });
    expect(screen.queryByAltText("Acme")).not.toBeInTheDocument();
    expect(screen.queryByAltText("Me")).not.toBeInTheDocument();
  });

  it("keeps a plain link when there is a single option", () => {
    render(<NewEventTypeButton profileOptions={[personal]} />);
    expect(screen.getByTestId("new-event-type")).toHaveAttribute("href", "?dialog=new&eventPage=me");
  });
});

describe("CreateEventTypeDialog", () => {
  beforeEach(() => {
    mutate.mockClear();
    queryData = {};
  });

  it("submits a personal event type without team fields and shows no scheduling type", async () => {
    render(<CreateEventTypeDialog profileOptions={[personal, team]} />);
    expect(screen.queryByTestId("scheduling-type-radio")).not.toBeInTheDocument();
    expect(screen.getByText("add_new_event_type")).toBeInTheDocument();

    await fillAndSubmit();
    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1));
    const values = mutate.mock.calls[0][0];
    expect(values.teamId).toBeUndefined();
    expect(values.schedulingType).toBeUndefined();
  });

  it("requires a scheduling type for a team and then submits teamId and schedulingType", async () => {
    queryData = { teamId: 7, eventPage: "team/acme" };
    render(<CreateEventTypeDialog profileOptions={[personal, team]} />);
    expect(screen.getByText("add_new_team_event_type")).toBeInTheDocument();
    expect(screen.getByTestId("event-type-owner")).toHaveTextContent("Acme");

    await fillAndSubmit();
    expect(await screen.findByTestId("scheduling-type-error")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("scheduling-type-round-robin"));
    await fillAndSubmit();
    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1));
    expect(mutate.mock.calls[0][0]).toMatchObject({ teamId: 7, schedulingType: "ROUND_ROBIN" });
  });

  it("preselects a valid scheduling type from the URL", async () => {
    queryData = { teamId: 7, schedulingType: "COLLECTIVE" };
    render(<CreateEventTypeDialog profileOptions={[team]} />);

    await fillAndSubmit();
    await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1));
    expect(mutate.mock.calls[0][0]).toMatchObject({ teamId: 7, schedulingType: "COLLECTIVE" });
  });

  it("clears teamId and schedulingType from the URL when the dialog closes", () => {
    render(<CreateEventTypeDialog profileOptions={[personal, team]} />);
    expect(capturedClearQueryParams).toEqual(expect.arrayContaining(["teamId", "schedulingType"]));
  });

  it("names the scheduling type radio group and links the error to it", async () => {
    queryData = { teamId: 7 };
    render(<CreateEventTypeDialog profileOptions={[personal, team]} />);
    expect(screen.getByRole("radiogroup", { name: "scheduling_type" })).toBeInTheDocument();

    await fillAndSubmit();
    const error = await screen.findByTestId("scheduling-type-error");
    expect(screen.getByRole("radiogroup", { name: "scheduling_type" })).toHaveAttribute(
      "aria-describedby",
      error.id
    );
  });

  it("does not show a personal-style URL prefix for a team event type", () => {
    queryData = { teamId: 7 };
    const { container } = render(<CreateEventTypeDialog profileOptions={[personal, team]} />);
    expect(container.querySelector("form")).toHaveAttribute("data-hide-url-prefix", "true");
  });

  it("keeps the URL prefix for a personal event type", () => {
    const { container } = render(<CreateEventTypeDialog profileOptions={[personal, team]} />);
    expect(container.querySelector("form")).toHaveAttribute("data-hide-url-prefix", "false");
  });

  it("does not repeat the team name through the owner avatar alt text", () => {
    queryData = { teamId: 7 };
    render(<CreateEventTypeDialog profileOptions={[personal, team]} />);
    expect(screen.queryByAltText("Acme")).not.toBeInTheDocument();
    expect(screen.getByTestId("event-type-owner")).toHaveTextContent("Acme");
  });

  it("gives each scheduling type radio a short name and a separate description", () => {
    queryData = { teamId: 7 };
    render(<CreateEventTypeDialog profileOptions={[personal, team]} />);
    const collective = screen.getByRole("radio", { name: "collective" });
    const roundRobin = screen.getByRole("radio", { name: "round_robin" });
    expect(collective).toHaveAccessibleDescription("collective_description");
    expect(roundRobin).toHaveAccessibleDescription("round_robin_description");
  });

  it("does not nest block paragraphs inside the radio labels or use a dangling label caption", () => {
    queryData = { teamId: 7 };
    const { container } = render(<CreateEventTypeDialog profileOptions={[personal, team]} />);
    const radioRoot = container.querySelector('[data-testid="scheduling-type-radio"]');
    expect(radioRoot?.querySelectorAll("label p")).toHaveLength(0);
    const labelsWithoutControl = Array.from(radioRoot?.querySelectorAll("label") ?? []).filter(
      (label) => !label.htmlFor
    );
    expect(labelsWithoutControl).toHaveLength(0);
  });

  it("never offers managed as a scheduling type", () => {
    queryData = { teamId: 7, schedulingType: "MANAGED" };
    render(<CreateEventTypeDialog profileOptions={[team]} />);
    expect(screen.queryByText("managed_event")).not.toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });

  it("shows a message instead of the form when the team is not creatable by the user", () => {
    queryData = { teamId: 99 };
    render(<CreateEventTypeDialog profileOptions={[personal, team]} />);
    expect(screen.getByTestId("team-not-allowed")).toBeInTheDocument();
    expect(screen.queryByTestId("title")).not.toBeInTheDocument();
  });
});
