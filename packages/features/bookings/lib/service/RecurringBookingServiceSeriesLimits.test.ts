import prismock from "@calcom/testing/lib/__mocks__/prisma";
import {
  createBookingScenario,
  getBooker,
  getDate,
  getGoogleCalendarCredential,
  getOrganizer,
  getScenarioData,
  mockCalendarToHaveNoBusySlots,
  mockSuccessfulVideoMeetingCreation,
  TestData,
} from "@calcom/testing/lib/bookingScenario/bookingScenario";
import process from "node:process";
import { getRecurringBookingService } from "@calcom/features/bookings/di/RecurringBookingService.container";
import { getRegularBookingService } from "@calcom/features/bookings/di/RegularBookingService.container";
import { getMockRequestDataForBooking } from "@calcom/testing/lib/bookingScenario/getMockRequestDataForBooking";
import { setupAndTeardown } from "@calcom/testing/lib/bookingScenario/setupAndTeardown";
import { test } from "@calcom/testing/lib/fixtures/fixtures";
import { v4 as uuidv4 } from "uuid";
import { describe, expect } from "vitest";

const DAY_IN_MS = 1000 * 60 * 60 * 24;
const timeout = process.env.CI ? 5000 : 30000;
const RECURRING_EVENT_TYPE_ID = 1;
const OTHER_EVENT_TYPE_ID = 2;
const NON_RECURRING_EVENT_TYPE_ID = 3;
const EVENT_TYPE_COUNT = 3;

async function setup() {
  const booker = getBooker({ email: "booker@example.com", name: "Booker" });
  const organizer = getOrganizer({
    name: "Organizer",
    email: "organizer@example.com",
    id: 101,
    schedules: [TestData.schedules.IstWorkHours],
    credentials: [getGoogleCalendarCredential()],
    selectedCalendars: [TestData.selectedCalendars.google],
    destinationCalendar: { integration: "google_calendar", externalId: "organizer@google-calendar.com" },
  });
  const plus1DateString = getDate({ dateIncrement: 1 }).dateString;
  const recurringEvent = { freq: 2, count: EVENT_TYPE_COUNT, interval: 1 };

  await createBookingScenario(
    getScenarioData({
      eventTypes: [
        { id: RECURRING_EVENT_TYPE_ID, slotInterval: 30, length: 30, recurringEvent, users: [{ id: 101 }] },
        { id: OTHER_EVENT_TYPE_ID, slotInterval: 30, length: 30, recurringEvent, users: [{ id: 101 }] },
        { id: NON_RECURRING_EVENT_TYPE_ID, slotInterval: 30, length: 30, users: [{ id: 101 }] },
      ],
      organizer,
      apps: [TestData.apps["google-calendar"], TestData.apps["daily-video"]],
    })
  );
  mockSuccessfulVideoMeetingCreation({
    metadataLookupKey: "dailyvideo",
    videoMeetingData: { id: "MOCK_ID", password: "MOCK_PASS", url: "http://mock-dailyvideo.example.com/m" },
  });
  await mockCalendarToHaveNoBusySlots("googlecalendar", {
    create: { id: "MOCKED_GOOGLE_CALENDAR_EVENT_ID", iCalUID: "MOCKED_GOOGLE_CALENDAR_ICS_ID" },
  });

  const recurringEventId = uuidv4();
  const buildSeries = ({
    length,
    eventTypeId = RECURRING_EVENT_TYPE_ID,
    offset = 0,
    rescheduleUids,
  }: {
    length: number;
    eventTypeId?: number;
    offset?: number;
    rescheduleUids?: string[];
  }) =>
    Array.from({ length }, (_unused, index) => {
      const base = getMockRequestDataForBooking({
        data: {
          eventTypeId,
          start: `${plus1DateString}T04:00:00.000Z`,
          end: `${plus1DateString}T04:30:00.000Z`,
          recurringEventId,
          recurringCount: length,
          rescheduleUid: rescheduleUids?.[index],
          responses: {
            email: booker.email,
            name: booker.name,
            location: { optionValue: "", value: "integrations:daily" },
          },
        },
      });
      const shift = (offset + index) * DAY_IN_MS;
      return {
        ...base,
        start: new Date(new Date(base.start).getTime() + shift).toISOString(),
        end: new Date(new Date(base.end).getTime() + shift).toISOString(),
      };
    });

  return { buildSeries };
}

function book(
  bookingData: Parameters<ReturnType<typeof getRecurringBookingService>["createBooking"]>[0]["bookingData"]
) {
  return getRecurringBookingService().createBooking({
    bookingData,
    bookingMeta: { userId: -1 },
    creationSource: "WEBAPP",
  });
}

describe("RecurringBookingService series limits", () => {
  setupAndTeardown();

  test(
    "refuses a series longer than the event type allows before writing any booking",
    async () => {
      const { buildSeries } = await setup();

      await expect(book(buildSeries({ length: EVENT_TYPE_COUNT + 1 }))).rejects.toThrow(
        "recurring_booking_exceeds_event_type_count"
      );
      expect(await prismock.booking.count()).toBe(0);
    },
    timeout
  );

  test(
    "refuses two occurrences on an event type that is not recurring",
    async () => {
      const { buildSeries } = await setup();

      await expect(
        book(buildSeries({ length: 2, eventTypeId: NON_RECURRING_EVENT_TYPE_ID }))
      ).rejects.toThrow("recurring_booking_exceeds_event_type_count");
      expect(await prismock.booking.count()).toBe(0);
    },
    timeout
  );

  test(
    "refuses occurrences that name different event types before writing any booking",
    async () => {
      const { buildSeries } = await setup();
      const [first, second] = buildSeries({ length: 2 });

      await expect(book([first, { ...second, eventTypeId: OTHER_EVENT_TYPE_ID }])).rejects.toThrow(
        "recurring_booking_mixed_event_types"
      );
      expect(await prismock.booking.count()).toBe(0);
    },
    timeout
  );

  test.each([
    { name: "an empty array", bookingData: [] },
    { name: "an object", bookingData: { eventTypeId: RECURRING_EVENT_TYPE_ID } },
    { name: "null", bookingData: null },
  ])(
    "refuses $name",
    async ({ bookingData }) => {
      await setup();

      await expect(book(bookingData as never)).rejects.toThrow("recurring_booking_requires_occurrences");
    },
    timeout
  );

  test(
    "refuses a single occurrence that claims a longer series than the event type allows",
    async () => {
      const { buildSeries } = await setup();
      const [first] = buildSeries({ length: 1 });

      await expect(book([{ ...first, recurringCount: 5000 }])).rejects.toThrow(
        "recurring_booking_exceeds_event_type_count"
      );
      expect(await prismock.booking.count()).toBe(0);
    },
    timeout
  );

  test.each([
    { name: "a number on the second of three", index: 1, recurringCount: 5000 },
    { name: "a string on the third of three", index: 2, recurringCount: "5000" },
  ])(
    "refuses $name that differs from the first occurrence before writing any booking",
    async ({ index, recurringCount }) => {
      const { buildSeries } = await setup();
      const series = buildSeries({ length: EVENT_TYPE_COUNT });
      series[index] = { ...series[index], recurringCount: recurringCount as never };

      await expect(book(series)).rejects.toThrow("recurring_booking_inconsistent_count");
      expect(await prismock.booking.count()).toBe(0);
    },
    timeout
  );

  test(
    "refuses a huge recurringCount on a single booking",
    async () => {
      const { buildSeries } = await setup();
      const [first] = buildSeries({ length: 1 });

      await expect(
        getRegularBookingService().createBooking({
          bookingData: { ...first, recurringCount: 5000 },
          bookingMeta: { userId: -1 },
          creationSource: "WEBAPP",
        })
      ).rejects.toThrow("recurring_booking_exceeds_event_type_count");
      expect(await prismock.booking.count()).toBe(0);
    },
    timeout
  );

  test.each([0, -1, 1.5])(
    "refuses a recurringCount of %s",
    async (recurringCount) => {
      const { buildSeries } = await setup();
      const [first] = buildSeries({ length: 1 });

      await expect(book([{ ...first, recurringCount }])).rejects.toThrow(
        "recurring_booking_exceeds_event_type_count"
      );
    },
    timeout
  );

  test(
    "books a full series of exactly the allowed length",
    async () => {
      const { buildSeries } = await setup();

      const created = await book(buildSeries({ length: EVENT_TYPE_COUNT }));

      expect(created).toHaveLength(EVENT_TYPE_COUNT);
    },
    timeout
  );

  test(
    "reschedules the remaining occurrences of a series",
    async () => {
      const { buildSeries } = await setup();
      const created = await book(buildSeries({ length: EVENT_TYPE_COUNT }));
      const remainingUids = created.slice(1).map((booking) => booking.uid as string);

      const rescheduled = await book(
        buildSeries({
          length: remainingUids.length,
          offset: EVENT_TYPE_COUNT + 1,
          rescheduleUids: remainingUids,
        })
      );

      expect(rescheduled).toHaveLength(remainingUids.length);
    },
    timeout
  );
});
