/**
 * Integration tests for round-robin team event booking: host qualification via the real
 * QualifiedHostsService, availability filtering, and organizer-only calendar/email delivery.
 */
import {
  createBookingScenario,
  getBooker,
  getDate,
  getGoogleCalendarCredential,
  getOrganizer,
  getScenarioData,
  mockCalendarToHaveNoBusySlots,
  TestData,
} from "@calcom/testing/lib/bookingScenario/bookingScenario";
import process from "node:process";
import { LuckyUserService } from "@calcom/features/bookings/lib/getLuckyUser";
import { ErrorCode } from "@calcom/lib/errorCodes";
import { BookingStatus, SchedulingType } from "@calcom/prisma/enums";
import { expectBookingToBeInDatabase } from "@calcom/testing/lib/bookingScenario/expects";
import { getMockRequestDataForBooking } from "@calcom/testing/lib/bookingScenario/getMockRequestDataForBooking";
import { setupAndTeardown } from "@calcom/testing/lib/bookingScenario/setupAndTeardown";
import { test } from "@calcom/testing/lib/fixtures/fixtures";
import { describe, expect, vi } from "vitest";
import { getNewBookingHandler } from "./getNewBookingHandler";

const timeout = process.env.CI ? 5000 : 20000;

const teams = [{ membership: { accepted: true }, team: { id: 1, name: "Team 1", slug: "team-1" } }];

function getHost({ id, email }: { id: number; email: string }) {
  return getOrganizer({
    name: `Host ${id}`,
    email,
    id,
    username: `host-${id}`,
    schedules: [TestData.schedules.IstWorkHours],
    credentials: [getGoogleCalendarCredential()],
    selectedCalendars: [TestData.selectedCalendars.google],
    destinationCalendar: {
      integration: TestData.apps["google-calendar"].type,
      externalId: `${email}-calendar`,
    },
    teams,
  });
}

function getRoundRobinScenario({ withBookingForHostA }: { withBookingForHostA: boolean }) {
  const hostA = getHost({ id: 101, email: "host-a@example.com" });
  const hostB = getHost({ id: 102, email: "host-b@example.com" });
  const { dateString } = getDate({ dateIncrement: 1 });

  const scenario = getScenarioData({
    eventTypes: [
      {
        id: 1,
        slotInterval: 30,
        length: 30,
        teamId: 1,
        schedulingType: SchedulingType.ROUND_ROBIN,
        users: [{ id: 101 }, { id: 102 }],
        hosts: [
          { userId: 101, isFixed: false },
          { userId: 102, isFixed: false },
        ],
      },
    ],
    bookings: withBookingForHostA
      ? [
          {
            uid: "host-a-busy-booking",
            eventTypeId: 1,
            userId: 101,
            status: BookingStatus.ACCEPTED,
            startTime: `${dateString}T05:00:00.000Z`,
            endTime: `${dateString}T05:30:00.000Z`,
          },
        ]
      : [],
    organizer: hostA,
    usersApartFromOrganizer: [hostB],
    apps: [TestData.apps["google-calendar"], TestData.apps["daily-video"]],
  });

  const booker = getBooker({ email: "booker@example.com", name: "Booker" });
  const bookingData = getMockRequestDataForBooking({
    data: {
      start: `${dateString}T05:00:00.000Z`,
      end: `${dateString}T05:30:00.000Z`,
      eventTypeId: 1,
      responses: { email: booker.email, name: booker.name, location: { optionValue: "", value: "New York" } },
    },
  });

  return { scenario, bookingData, hostA, hostB };
}

function getOrganizerNotificationRecipients(emails: { to: string; html: string }[]) {
  return emails.filter((email) => email.html.includes("new_event_scheduled")).map((email) => email.to);
}

describe("handleNewBooking - team round robin", () => {
  setupAndTeardown();

  test(
    "assigns the free host when the other host is busy, and only that host gets the calendar event and email",
    async ({ emails }) => {
      const handleNewBooking = getNewBookingHandler();
      const { scenario, bookingData } = getRoundRobinScenario({ withBookingForHostA: true });
      await createBookingScenario(scenario);
      const calendarMock = await mockCalendarToHaveNoBusySlots("googlecalendar", {
        create: { uid: "MOCK_ID", iCalUID: "MOCKED_ICS" },
      });

      const createdBooking = await handleNewBooking({ bookingData });

      expect(createdBooking.userId).toBe(102);
      await expectBookingToBeInDatabase({
        uid: createdBooking.uid!,
        eventTypeId: 1,
        userId: 102,
        status: BookingStatus.ACCEPTED,
      });

      expect(calendarMock.createEventCalls).toHaveLength(1);
      const { calEvent } = calendarMock.createEventCalls[0].args;
      expect(calEvent.organizer.email).toBe("host-b@example.com");
      expect(calEvent.team?.members ?? []).toEqual([]);
      expect(calEvent.attendees.map((attendee) => attendee.email)).toEqual(["booker@example.com"]);
      expect(calEvent.destinationCalendar?.[0]?.externalId).toBe("host-b@example.com-calendar");

      const recipients = getOrganizerNotificationRecipients(emails.get());
      expect(recipients).toEqual(["host-b@example.com"]);
    },
    timeout
  );

  test(
    "assigns the host picked by getLuckyUser when both hosts are free",
    async ({ emails }) => {
      const handleNewBooking = getNewBookingHandler();
      const { scenario, bookingData } = getRoundRobinScenario({ withBookingForHostA: false });
      await createBookingScenario(scenario);
      const calendarMock = await mockCalendarToHaveNoBusySlots("googlecalendar", {
        create: { uid: "MOCK_ID", iCalUID: "MOCKED_ICS" },
      });
      const luckyUserSpy = vi.spyOn(LuckyUserService.prototype, "getLuckyUser");

      const createdBooking = await handleNewBooking({ bookingData });

      expect(luckyUserSpy).toHaveBeenCalled();
      const luckyUser = (await luckyUserSpy.mock.results[0].value) as { id: number; email: string };
      expect(createdBooking.userId).toBe(luckyUser.id);

      expect(calendarMock.createEventCalls).toHaveLength(1);
      const { calEvent } = calendarMock.createEventCalls[0].args;
      expect(calEvent.organizer.email).toBe(luckyUser.email);
      expect(calEvent.team?.members ?? []).toEqual([]);

      expect(getOrganizerNotificationRecipients(emails.get())).toEqual([luckyUser.email]);
    },
    timeout
  );

  test(
    "rejects the booking with NoAvailableUsersFound when every host is busy",
    async () => {
      const handleNewBooking = getNewBookingHandler();
      const { scenario, bookingData } = getRoundRobinScenario({ withBookingForHostA: true });
      scenario.bookings.push({
        uid: "host-b-busy-booking",
        eventTypeId: 1,
        userId: 102,
        status: BookingStatus.ACCEPTED,
        startTime: bookingData.start,
        endTime: bookingData.end,
      } as (typeof scenario.bookings)[number]);
      await createBookingScenario(scenario);
      mockCalendarToHaveNoBusySlots("googlecalendar", { create: { uid: "MOCK_ID" } });

      await expect(handleNewBooking({ bookingData })).rejects.toThrowError(ErrorCode.NoAvailableUsersFound);
    },
    timeout
  );

  test(
    "fails closed with NoAvailableUsersFound when the team event has no host rows",
    async () => {
      const handleNewBooking = getNewBookingHandler();
      const { scenario, bookingData } = getRoundRobinScenario({ withBookingForHostA: false });
      scenario.eventTypes[0].hosts = [];
      await createBookingScenario(scenario);

      await expect(handleNewBooking({ bookingData })).rejects.toThrowError(ErrorCode.NoAvailableUsersFound);
    },
    timeout
  );
});
