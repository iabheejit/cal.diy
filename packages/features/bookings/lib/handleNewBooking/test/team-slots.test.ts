/**
 * Integration tests for slots.getSchedule on a team event addressed by team slug + event slug.
 */
import {
  createBookingScenario,
  getDate,
  getGoogleCalendarCredential,
  getOrganizer,
  getScenarioData,
  mockCalendarToHaveNoBusySlots,
  TestData,
} from "@calcom/testing/lib/bookingScenario/bookingScenario";
import dayjs from "@calcom/dayjs";
import { getAvailableSlotsService } from "@calcom/features/di/containers/AvailableSlots";
import { SchedulingType } from "@calcom/prisma/enums";
import { setupAndTeardown } from "@calcom/testing/lib/bookingScenario/setupAndTeardown";
import { describe, expect, test } from "vitest";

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
    teams,
  });
}

async function createTeamScenario({ withHosts = true }: { withHosts?: boolean } = {}) {
  mockCalendarToHaveNoBusySlots("googlecalendar");
  await createBookingScenario(
    getScenarioData({
      eventTypes: [
        {
          id: 1,
          slug: "team-rr",
          slotInterval: 60,
          length: 60,
          teamId: 1,
          schedulingType: SchedulingType.ROUND_ROBIN,
          users: [{ id: 101 }, { id: 102 }],
          hosts: withHosts
            ? [
                { userId: 101, isFixed: false },
                { userId: 102, isFixed: false },
              ]
            : [],
        },
      ],
      organizer: getHost({ id: 101, email: "host-a@example.com" }),
      usersApartFromOrganizer: [getHost({ id: 102, email: "host-b@example.com" })],
      apps: [TestData.apps["google-calendar"]],
    })
  );
}

function getInput(overrides: Record<string, unknown> = {}) {
  const { dateString } = getDate({ dateIncrement: 1 });
  return {
    usernameList: ["team-1"],
    eventTypeSlug: "team-rr",
    isTeamEvent: true,
    startTime: dayjs(`${dateString}T00:00:00.000Z`).toISOString(),
    endTime: dayjs(`${dateString}T23:59:59.999Z`).toISOString(),
    timeZone: "Asia/Kolkata",
    orgSlug: null,
    ...overrides,
  };
}

describe("slots.getSchedule - team event by slug", () => {
  setupAndTeardown();

  test("returns slots for a team event with two free hosts", async () => {
    await createTeamScenario();

    const result = await getAvailableSlotsService().getAvailableSlots({ input: getInput() });

    const allSlots = Object.values(result.slots).flat();
    expect(allSlots.length).toBeGreaterThan(0);
  });

  test("returns no slots for a team event without host rows", async () => {
    await createTeamScenario({ withHosts: false });

    const result = await getAvailableSlotsService().getAvailableSlots({ input: getInput() });

    expect(Object.values(result.slots).flat()).toEqual([]);
  });

  test("rejects an unknown team slug with NOT_FOUND", async () => {
    await createTeamScenario();

    await expect(
      getAvailableSlotsService().getAvailableSlots({ input: getInput({ usernameList: ["no-such-team"] }) })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("rejects an unknown event slug in a known team with NOT_FOUND", async () => {
    await createTeamScenario();

    await expect(
      getAvailableSlotsService().getAvailableSlots({ input: getInput({ eventTypeSlug: "missing" }) })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("rejects a personal username when isTeamEvent is true", async () => {
    await createTeamScenario();

    await expect(
      getAvailableSlotsService().getAvailableSlots({ input: getInput({ usernameList: ["host-101"] }) })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
