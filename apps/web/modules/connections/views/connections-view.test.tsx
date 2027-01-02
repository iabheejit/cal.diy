import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ConnectionsView from "./connections-view";

const mocks = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  setData: vi.fn(),
  saveTo: vi.fn(),
  setDefault: vi.fn(),
  remove: vi.fn(),
  connect: vi.fn(),
  connectOptions: vi.fn(),
  refetch: vi.fn(),
  invalidate: vi.fn(),
  oauthToast: vi.fn(),
  mutation: { isPending: false } as Record<string, unknown>,
}));

vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: (key: string) => key }) }));
vi.mock("@lib/hooks/useOAuthErrorToast", () => ({ useOAuthErrorToast: mocks.oauthToast }));
vi.mock("@calcom/ui/components/toast", () => ({ showToast: vi.fn() }));
vi.mock("@calcom/app-store/_utils/useAddAppMutation", () => ({
  default: (_type: null, options: unknown) => {
    mocks.connectOptions(options);
    return { mutate: mocks.connect };
  },
}));
vi.mock("../../../../../packages/platform/atoms/destination-calendar/DestinationReminderSelector", () => ({
  DestinationReminderSelector: () => <div data-testid="reminder" />,
}));
vi.mock("@calcom/trpc/react", () => {
  const query = (key: string) => ({
    useQuery: () => ({
      data: mocks.state[key],
      isPending: false,
      isFetching: mocks.state.fetching === key,
      isError: mocks.state.error === key,
      refetch: mocks.refetch,
    }),
  });
  const { invalidate } = mocks;
  return {
    trpc: {
      useUtils: () => ({
        viewer: {
          calendars: { connectedCalendars: { invalidate, cancel: vi.fn(), setData: mocks.setData } },
          apps: { integrations: { invalidate }, getUsersDefaultConferencingApp: { invalidate } },
        },
      }),
      viewer: {
        calendars: {
          connectedCalendars: query("calendars"),
          setDestinationCalendar: { useMutation: () => ({ ...mocks.mutation, mutate: mocks.saveTo }) },
          setDestinationReminder: { useMutation: () => ({}) },
        },
        credentials: { delete: { useMutation: () => ({ mutate: mocks.remove }) } },
        apps: {
          integrations: {
            useQuery: ({ variant }: { variant: string }) => query(variant).useQuery(),
          },
          getUsersDefaultConferencingApp: query("defaultVideo"),
          updateUserDefaultConferencingApp: { useMutation: () => ({ mutate: mocks.setDefault }) },
        },
      },
    },
  };
});

const calendar = (externalId: string, credentialId: number, overrides = {}) => ({
  externalId,
  name: externalId,
  primary: null,
  readOnly: false,
  isSelected: false,
  credentialId,
  ...overrides,
});
const googleApp = { type: "google_calendar", slug: "google-calendar", name: "Google Calendar" };
const zohoApp = { type: "zoho_calendar", slug: "zohocalendar", name: "Zoho Calendar" };
const appItem = (app: object, overrides = {}) => ({
  ...app,
  isGlobal: false,
  teams: [],
  userCredentialIds: [],
  invalidCredentialIds: [],
  ...overrides,
});
const google = {
  integration: googleApp,
  credentialId: 1,
  primary: { email: "asha@example.com" },
  calendars: [calendar("Work", 1, { primary: true, isSelected: true }), calendar("Personal", 1)],
};
const zoho = { integration: zohoApp, credentialId: 2, calendars: [calendar("Zoho main", 2)] };
const meet = appItem(
  { type: "google_video", slug: "google-meet", name: "Google Meet" },
  { userCredentialIds: [3] }
);
const apps = [appItem(googleApp), appItem(zohoApp)];

const setup = (overrides: Record<string, unknown> = {}) => {
  mocks.state = {
    calendars: {
      connectedCalendars: [google, zoho],
      destinationCalendar: { integration: "google_calendar", externalId: "Work", credentialId: 1 },
    },
    calendar: { items: apps },
    conferencing: { items: [meet] },
    defaultVideo: { appSlug: "google-meet" },
    ...overrides,
  };
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ConnectionsView />
    </QueryClientProvider>
  );
};

describe("ConnectionsView", () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) if (vi.isMockFunction(mock)) mock.mockReset();
    vi.unstubAllGlobals();
    mocks.mutation = { isPending: false };
  });

  it("starts with Google and Zoho to connect, and comes back to this page", () => {
    setup({ calendars: { connectedCalendars: [], destinationCalendar: {} }, conferencing: { items: [] } });

    fireEvent.click(screen.getByRole("button", { name: "connect: Zoho Calendar" }));

    expect(screen.getByRole("button", { name: "connect: Google Calendar" })).toBeTruthy();
    expect(mocks.connect).toHaveBeenCalledWith({ type: "zoho_calendar" });
    expect(mocks.connectOptions).toHaveBeenCalledWith(
      expect.objectContaining({ returnTo: expect.stringMatching(/\/connections$/) })
    );
    expect(screen.queryByTestId("busy-calendars")).toBeNull();
    expect(screen.queryByTestId("save-bookings-to")).toBeNull();
  });

  it("saves a ticked calendar without asking the providers again", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    setup();

    fireEvent.click(screen.getByRole("checkbox", { name: "Personal" }));

    await waitFor(() => expect(mocks.setData).toHaveBeenCalledTimes(1));
    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      integration: "google_calendar",
      externalId: "Personal",
      credentialId: "1",
    });
  });

  it("asks for the list again when a tick interrupts it", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    setup({ fetching: "calendars" });

    fireEvent.click(screen.getByRole("checkbox", { name: "Personal" }));

    await waitFor(() => expect(mocks.invalidate).toHaveBeenCalledTimes(1));
    expect(mocks.setData.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.invalidate.mock.invocationCallOrder[0]
    );
  });

  it("keeps the calendars focusable while one is being saved, and ignores another choice", () => {
    mocks.mutation = {
      isPending: true,
      variables: { integration: "google_calendar", externalId: "Personal" },
    };
    setup();
    const radio = screen.getByRole("radio", { name: "Zoho main" });

    fireEvent.click(radio);

    expect(radio.hasAttribute("disabled")).toBe(false);
    expect(mocks.saveTo).not.toHaveBeenCalled();
  });

  it("does not claim that nothing is checked, or that Meet is ready, when a connection can't be read", () => {
    setup({
      calendars: {
        connectedCalendars: [
          { integration: googleApp, credentialId: 1, error: { message: "x" } },
          { ...google, credentialId: 5, calendars: [calendar("Other", 5)] },
        ],
        destinationCalendar: { integration: "google_calendar", externalId: "Work", credentialId: 1 },
      },
      calendar: { items: [appItem(googleApp, { invalidCredentialIds: [1] })] },
    });

    expect(screen.queryByText("no_busy_calendar_checked")).toBeNull();
    expect(screen.queryByText("google_meet_ready")).toBeNull();
    expect(screen.getByText("google_meet_not_ready")).toBeTruthy();
    expect(screen.getByText("calendar_connection_replaced")).toBeTruthy();
  });

  it("still shows the page when the default video app is unknown, and reports sign-in errors", () => {
    setup({ defaultVideo: undefined, error: "defaultVideo" });
    expect(screen.getByTestId("video-connections")).toBeTruthy();
    expect(mocks.oauthToast).toHaveBeenCalled();
  });

  it("keeps the old tick when saving fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    setup();
    const work = screen.getByRole("checkbox", { name: "Work" });

    await act(async () => {
      fireEvent.click(work);
    });

    await waitFor(() => expect(work.getAttribute("aria-checked")).toBe("true"));
    expect(mocks.setData).not.toHaveBeenCalled();
  });

  it("warns when no calendar is checked", () => {
    setup({
      calendars: {
        connectedCalendars: [zoho],
        destinationCalendar: { integration: "zoho_calendar", externalId: "Zoho main" },
      },
    });
    expect(screen.getByText("no_busy_calendar_checked")).toBeTruthy();
  });

  it("changes where bookings are saved", () => {
    setup();
    fireEvent.click(screen.getByRole("radio", { name: "Zoho main" }));
    expect(mocks.saveTo).toHaveBeenCalledWith({ integration: "zoho_calendar", externalId: "Zoho main" });
  });

  it("offers Google when bookings are saved where Meet links can't be made", () => {
    setup({
      calendars: {
        connectedCalendars: [google, zoho],
        destinationCalendar: { integration: "zoho_calendar", externalId: "Zoho main" },
      },
    });

    fireEvent.click(screen.getByRole("button", { name: "save_to_google_instead" }));

    expect(screen.getByText("google_meet_not_ready")).toBeTruthy();
    expect(mocks.saveTo).toHaveBeenCalledWith({ integration: "google_calendar", externalId: "Work" });
    expect(screen.queryByTestId("reminder")).toBeNull();
  });

  it("asks to reconnect an expired connection, and to retry one that could not be read", () => {
    setup({
      calendars: {
        connectedCalendars: [
          { integration: googleApp, credentialId: 1, error: { message: "x" } },
          { integration: zohoApp, credentialId: 2, error: { message: "x" } },
        ],
        destinationCalendar: { integration: "google_calendar", externalId: "Work", credentialId: 1 },
      },
      calendar: { items: [appItem(googleApp, { invalidCredentialIds: [1] }), appItem(zohoApp)] },
    });

    const googleRow = within(screen.getByTestId("connection-google-calendar"));
    const zohoRow = within(screen.getByTestId("connection-zohocalendar"));
    expect(googleRow.getByText("calendar_connection_expired")).toBeTruthy();
    expect(googleRow.getByRole("button", { name: "reconnect: Google Calendar" })).toBeTruthy();
    expect(zohoRow.queryByRole("button", { name: "reconnect: Zoho Calendar" })).toBeNull();
    expect(screen.getByText("saved_calendar_unavailable")).toBeTruthy();

    fireEvent.click(zohoRow.getByRole("button", { name: "try_again: Zoho Calendar" }));
    expect(mocks.refetch).toHaveBeenCalled();
  });

  it("disconnects only after a confirmation", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "disconnect: Zoho Calendar" }));
    expect(mocks.remove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("dialog-confirmation"));
    expect(mocks.remove).toHaveBeenCalledWith({ id: 2 });
  });

  it("sets the default video app, and hides that for apps that can't work yet", () => {
    const zoom = appItem({ type: "zoom_video", slug: "zoom", name: "Zoom" }, { userCredentialIds: [4] });
    setup({
      calendars: { connectedCalendars: [zoho], destinationCalendar: {} },
      conferencing: { items: [meet, zoom] },
      defaultVideo: null,
    });

    fireEvent.click(screen.getByRole("button", { name: "set_as_default: Zoom" }));

    expect(mocks.setDefault).toHaveBeenCalledWith({ appSlug: "zoom" });
    expect(screen.getByText("meet_needs_google_calendar")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "set_as_default: Google Meet" })).toBeNull();
    expect(screen.getByText("video_meetings_no_default")).toBeTruthy();
  });

  it("offers a retry when the page can't be loaded", () => {
    setup({ calendars: undefined, error: "calendars" });
    fireEvent.click(screen.getByRole("button", { name: "try_again" }));
    expect(mocks.refetch).toHaveBeenCalled();
  });
});
