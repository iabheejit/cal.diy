import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserCalendarSwitch } from "./CalendarSwitch";

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }));

vi.mock("@calcom/ui/components/toast", () => ({ showToast }));
vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: (key: string) => key }) }));
vi.mock("@calcom/trpc/react", () => ({
  trpc: {
    useUtils: () => ({
      viewer: {
        apps: { integrations: { invalidate: vi.fn() } },
        calendars: { connectedCalendars: { invalidate: vi.fn() } },
      },
    }),
  },
}));

describe("CalendarSwitch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    showToast.mockReset();
  });

  it.each([true, false])("goes back to checked=%s when the change is refused", async (isChecked) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 500 })));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <UserCalendarSwitch
          title="Work"
          name="Work"
          externalId="cal"
          type="google_calendar"
          isChecked={isChecked}
          credentialId={1}
          delegationCredentialId={null}
        />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole("switch"));

    await waitFor(() => expect(showToast).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe(String(isChecked))
    );
  });
});
