import "@calcom/features/bookings/Booker/__mocks__/config";
import "./__mocks__/OverlayCalendar";
import "./__mocks__/AvailableTimeSlots";
import "./__mocks__/DryRunMessage";
import "./__mocks__/EventMeta";
import "./__mocks__/Header";
import "./__mocks__/LargeCalendar";
import "@calcom/lib/__mocks__/logger";

import { vi } from "vitest";

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/navigation")>();
  return {
    ...actual,
    useRouter: () => ({
      push: vi.fn(),
      replace: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
      prefetch: vi.fn(),
    }),
    usePathname: () => "/test-path",
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({}),
  };
});

import "@calcom/dayjs/__mocks__";
import "@calcom/web/modules/auth/components/Turnstile";

import { render, screen } from "@calcom/features/bookings/Booker/__tests__/test-utils";
import type { BookerProps } from "@calcom/features/bookings/Booker/types";
import { fireEvent } from "@testing-library/react";
import type { WrappedBookerProps } from "../types";
import { Booker } from "./Booker";

vi.mock("./BookEventForm", () => ({ BookEventForm: () => null }));
vi.mock("./BookEventForm/BookFormAsModal", () => ({ BookFormAsModal: () => null }));
vi.mock("@calcom/atoms/hooks/useIsPlatformBookerEmbed", () => ({ useIsPlatformBookerEmbed: () => false }));
vi.mock("@calcom/atoms/hooks/useIsPlatform", () => ({ useIsPlatform: () => false }));

// The real DatePicker and the real NoAvailabilityDialog are used on purpose: a rate-limited
// response leaves the schedule with no data, which they would read as "no availability this month".
const event = {
  data: { id: 1, title: "Test Event", seatsPerTimeSlot: 1, subsetOfUsers: [], periodType: "UNLIMITED" },
  isSuccess: true,
  isPending: false,
};

const rateLimitedError = {
  message: "Rate limit exceeded",
  data: { code: "TOO_MANY_REQUESTS", httpStatus: 429 },
};

const baseProps = {
  username: "testuser",
  eventSlug: "test-event",
  entity: { considerUnpublished: false },
  event,
  slots: {
    selectedTimeslot: null,
    setSelectedTimeslot: vi.fn(),
    allSelectedTimeslots: [],
    quickAvailabilityChecks: [],
  },
  bookerForm: {
    key: "form-key",
    bookerFormErrorRef: { current: null },
    formEmail: "",
    bookingForm: { watch: vi.fn(), setValue: vi.fn(), getValues: vi.fn().mockReturnValue({ responses: {} }) },
    errors: {},
  },
  bookings: { handleBookEvent: vi.fn(), errors: {}, loadingStates: {} },
  verifyEmail: {
    isEmailVerificationModalVisible: false,
    setEmailVerificationModalVisible: vi.fn(),
    handleVerifyEmail: vi.fn(),
    renderConfirmNotVerifyEmailButtonCond: true,
    isVerificationCodeSending: false,
  },
  calendars: {
    overlayBusyDates: [],
    isOverlayCalendarEnabled: false,
    connectedCalendars: [],
    loadingConnectedCalendar: false,
    onToggleCalendar: vi.fn(),
  },
  bookerLayout: {
    shouldShowFormInDialog: false,
    extraDays: 7,
    columnViewExtraDays: { current: 7 },
    isMobile: false,
    layout: "MONTH_VIEW",
    hideEventTypeDetails: false,
    isEmbed: false,
    bookerLayouts: { enabledLayouts: [] },
    hasDarkBackground: false,
  },
  verifyCode: null,
  isPlatform: false,
  orgBannerUrl: null,
  customClassNames: {},
  userLocale: "en",
  hasValidLicense: true,
  isBookingDryRun: false,
  renderCaptcha: false,
  onOverlayClickNoCalendar: vi.fn(),
  onClickOverlayContinue: vi.fn(),
  onOverlaySwitchStateChange: vi.fn(),
  extraOptions: {},
  sessionUsername: null,
  rescheduleUid: null,
  hasSession: false,
};

const today = new Date().toISOString().slice(0, 10);

const renderBooker = (
  schedule: Record<string, unknown>,
  state: "selecting_date" | "selecting_time" = "selecting_date"
) => {
  const setSelectedDate = vi.fn();
  const setDayCount = vi.fn();
  render(<Booker {...({ ...baseProps, schedule } as unknown as BookerProps & WrappedBookerProps)} />, {
    mockStore: { state, setSelectedDate, setDayCount },
  });
  return { setSelectedDate, setDayCount };
};

describe("Booker when the slots request is rate limited", () => {
  it("control: an empty, non-limited schedule makes the real date picker jump to the next month", () => {
    const { setSelectedDate } = renderBooker({
      data: { slots: {} },
      isPending: false,
      error: null,
      invalidate: vi.fn(),
    });

    expect(setSelectedDate).toHaveBeenCalled();
  });

  it("keeps the month, opens no dialog and shows the alert in place of the date picker", () => {
    const { setSelectedDate, setDayCount } = renderBooker({
      data: undefined,
      isPending: false,
      isError: true,
      error: rateLimitedError,
      invalidate: vi.fn(),
    });

    expect(setSelectedDate).not.toHaveBeenCalled();
    expect(setDayCount).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("available-time-slots")).not.toBeInTheDocument();
    expect(screen.queryByText("Test Large Calendar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("calendar-empty-cells")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.getByRole("alert").closest(".main")).not.toBeNull();
  });

  it("retries the same month without changing the browsed date", () => {
    const invalidate = vi.fn();
    const { setSelectedDate } = renderBooker({
      data: undefined,
      isPending: false,
      error: rateLimitedError,
      invalidate,
    });

    fireEvent.click(screen.getByRole("button", { name: "try_again" }));

    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(setSelectedDate).not.toHaveBeenCalled();
  });

  it("keeps loaded slots usable when a later refetch is limited", () => {
    renderBooker(
      {
        data: { slots: { [today]: [{ time: `${today}T23:00:00Z` }] } },
        isPending: false,
        error: rateLimitedError,
        invalidate: vi.fn(),
      },
      "selecting_time"
    );

    expect(screen.getByTestId("available-time-slots")).toBeInTheDocument();
    expect(screen.getByRole("alert").closest(".main")).not.toBeNull();
  });
});
