/**
 * Integration tests for collective team event booking: every host must be free, every host is on the
 * calendar event and receives the organizer-notification email.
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
import { ErrorCode } from "@calcom/lib/errorCodes";
import { BookingStatus, SchedulingType } from "@calcom/prisma/enums";
import { expectBookingToBeInDatabase } from "@calcom/testing/lib/bookingScenario/expects";
import { getMockRequestDataForBooking } from "@calcom/testing/lib/bookingScenario/getMockRequestDataForBooking";
import { setupAndTeardown } from "@calcom/testing/lib/bookingScenario/setupAndTeardown";
import { test } from "@calcom/testing/lib/fixtures/fixtures";
import { describe, expect } from "vitest";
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

function getCollectiveScenario({ hostBBusy }: { hostBBusy: boolean }) {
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
        schedulingType: SchedulingType.COLLECTIVE,
        users: [{ id: 101 }, { id: 102 }],
        hosts: [
          { userId: 101, isFixed: true },
          { userId: 102, isFixed: true },
        ],
      },
    ],
    bookings: hostBBusy
      ? [
          {
            uid: "host-b-busy-booking",
            eventTypeId: 1,
            userId: 102,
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

  return { scenario, bookingData };
}

function getOrganizerNotificationRecipients(emails: { to: string; html: string }[]) {
  return emails
    .filter((email) => email.html.includes("new_event_scheduled"))
    .map((email) => email.to)
    .sort();
}

describe("handleNewBooking - team collective", () => {
  setupAndTeardown();

  test(
    "puts both hosts on the calendar event and emails both when both are free",
    async ({ emails }) => {
      const handleNewBooking = getNewBookingHandler();
      const { scenario, bookingData } = getCollectiveScenario({ hostBBusy: false });
      await createBookingScenario(scenario);
      const calendarMock = await mockCalendarToHaveNoBusySlots("googlecalendar", {
        create: { uid: "MOCK_ID", iCalUID: "MOCKED_ICS" },
      });

      const createdBooking = await handleNewBooking({ bookingData });

      await expectBookingToBeInDatabase({
        uid: createdBooking.uid!,
        eventTypeId: 1,
        status: BookingStatus.ACCEPTED,
      });

      const { calEvent } = calendarMock.createEventCalls[0].args;
      const hostEmails = [calEvent.organizer.email, ...(calEvent.team?.members ?? []).map((m) => m.email)];
      expect(hostEmails.sort()).toEqual(["host-a@example.com", "host-b@example.com"]);

      expect(getOrganizerNotificationRecipients(emails.get())).toEqual([
        "host-a@example.com",
        "host-b@example.com",
      ]);
    },
    timeout
  );

  test(
    "rejects the booking with FixedHostsUnavailableForBooking when one host is busy",
    async ({ emails }) => {
      const handleNewBooking = getNewBookingHandler();
      const { scenario, bookingData } = getCollectiveScenario({ hostBBusy: true });
      await createBookingScenario(scenario);
      await mockCalendarToHaveNoBusySlots("googlecalendar", { create: { uid: "MOCK_ID" } });

      await expect(handleNewBooking({ bookingData })).rejects.toThrowError(
        ErrorCode.FixedHostsUnavailableForBooking
      );
      expect(emails.get() ?? []).toEqual([]);
    },
    timeout
  );

  test(
    "fails closed with NoAvailableUsersFound when the team event has no host rows",
    async () => {
      const handleNewBooking = getNewBookingHandler();
      const { scenario, bookingData } = getCollectiveScenario({ hostBBusy: false });
      scenario.eventTypes[0].hosts = [];
      await createBookingScenario(scenario);

      await expect(handleNewBooking({ bookingData })).rejects.toThrowError(ErrorCode.NoAvailableUsersFound);
    },
    timeout
  );
});
