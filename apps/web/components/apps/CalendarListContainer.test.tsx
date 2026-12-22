import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarListContainer } from "./CalendarListContainer";

const { showToast, query } = vi.hoisted(() => ({ showToast: vi.fn(), query: { error: "" } }));

vi.mock("@calcom/ui/components/toast", () => ({ showToast }));
vi.mock("@lib/hooks/useRouterQuery", () => ({
  default: () => ({ error: query.error, setQuery: vi.fn() }),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: (key: string) => key }) }));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({}),
    viewer: { calendars: { setDestinationCalendar: { useMutation: () => ({}) } } },
  },
}));
vi.mock("@calcom/web/app/(use-page-wrapper)/settings/(settings-layout)/my-account/calendars/actions", () => ({
  revalidateSettingsCalendars: vi.fn(),
}));

const renderContainer = () =>
  render(
    <CalendarListContainer
      connectedCalendars={{ connectedCalendars: [], destinationCalendar: undefined } as never}
      installedCalendars={{ items: [] } as never}
    />
  );

describe("CalendarListContainer OAuth errors", () => {
  beforeEach(() => {
    showToast.mockReset();
  });

  it.each([
    "oauth_access_denied",
    "oauth_connection_failed",
    "zoho_unsupported_data_centre",
    "oauth_state_invalid",
    "account_already_linked",
  ])("shows %s", (error) => {
    query.error = error;
    renderContainer();

    expect(showToast).toHaveBeenCalledWith(error, "error", { id: error });
  });

  it("ignores a value that is not a known error", () => {
    query.error = "Click here to claim a prize";
    renderContainer();

    expect(showToast).not.toHaveBeenCalled();
  });
});
