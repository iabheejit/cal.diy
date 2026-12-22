import type { PrismaClient } from "@calcom/prisma";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getConnectedDestinationCalendarsAndEnsureDefaultsInDb } from "./getConnectedDestinationCalendars";

const getConnectedCalendars = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ connectedCalendars: [], destinationCalendar: undefined })
);

vi.mock("@calcom/features/calendars/lib/CalendarManager", () => ({
  getConnectedCalendars,
  getCalendarCredentials: vi.fn().mockReturnValue([]),
  cleanIntegrationKeys: vi.fn(),
}));

vi.mock("@calcom/app-store/delegationCredential", () => ({
  enrichUserWithDelegationCredentialsIncludeServiceAccountKey: vi.fn().mockResolvedValue({ credentials: [] }),
}));

const { updateDestination, createDestination, createSelected } = vi.hoisted(() => ({
  updateDestination: vi.fn(),
  createDestination: vi.fn(),
  createSelected: vi.fn(),
}));

vi.mock("@calcom/prisma", () => {
  const prisma = { destinationCalendar: { update: updateDestination } };
  return { default: prisma, prisma };
});
vi.mock("@calcom/features/calendars/repositories/DestinationCalendarRepository", () => ({
  DestinationCalendarRepository: { createIfNotExistsForUser: createDestination },
}));
vi.mock("@calcom/features/selectedCalendar/repositories/SelectedCalendarRepository", () => ({
  SelectedCalendarRepository: { createIfNotExists: createSelected },
}));

describe("getConnectedDestinationCalendarsAndEnsureDefaultsInDb", () => {
  // Session users are loaded without credentialId on their selected calendars
  it("tells which connection each selected calendar belongs to", async () => {
    const rows = ["owned", "unowned"].map((id) => ({
      id,
      externalId: id,
      integration: "google_calendar",
      eventTypeId: null,
      updatedAt: null,
      googleChannelId: null,
    }));
    const prisma = {
      credential: { findMany: vi.fn().mockResolvedValue([{ id: 7, selectedCalendars: [{ id: "owned" }] }]) },
    } as unknown as PrismaClient;

    await getConnectedDestinationCalendarsAndEnsureDefaultsInDb({
      user: {
        id: 1,
        email: "host@example.com",
        allSelectedCalendars: rows,
        userLevelSelectedCalendars: rows,
        destinationCalendar: null,
      },
      onboarding: false,
      prisma,
    });

    expect(
      getConnectedCalendars.mock.calls[0][1].map((row: { credentialId: number }) => row.credentialId)
    ).toEqual([7, null]);
  });
});

describe("replacing the destination calendar", () => {
  const calendarOf = (credentialId: number, externalId: string, extra: object = {}) => ({
    externalId,
    integration: "google_calendar",
    name: externalId,
    email: externalId,
    primary: true,
    readOnly: false,
    isSelected: false,
    credentialId,
    delegationCredentialId: null,
    ...extra,
  });
  const connection = (credentialId: number, calendars?: ReturnType<typeof calendarOf>[]) => ({
    integration: { type: "google_calendar" },
    credentialId,
    delegationCredentialId: null,
    ...(calendars
      ? { primary: calendars.find((calendar) => calendar.primary), calendars }
      : { error: { message: "Could not get connected calendars" } }),
  });
  const destination = (credentialId: number | null, externalId = "gone@example.com") => ({
    id: 1,
    userId: 1,
    integration: "google_calendar",
    externalId,
    primaryEmail: externalId,
    credentialId,
    delegationCredentialId: null,
    eventTypeId: null,
  });

  const run = (
    connectedCalendars: ReturnType<typeof connection>[],
    destinationCalendar: ReturnType<typeof destination> | null,
    onboarding = false
  ) => {
    getConnectedCalendars.mockResolvedValue({ connectedCalendars, destinationCalendar: undefined });
    return getConnectedDestinationCalendarsAndEnsureDefaultsInDb({
      user: {
        id: 1,
        email: "host@example.com",
        allSelectedCalendars: [],
        userLevelSelectedCalendars: [],
        destinationCalendar,
      } as unknown as Parameters<typeof getConnectedDestinationCalendarsAndEnsureDefaultsInDb>[0]["user"],
      onboarding,
      prisma: { credential: { findMany: vi.fn().mockResolvedValue([]) } } as unknown as PrismaClient,
    });
  };

  beforeEach(() => {
    updateDestination.mockReset().mockImplementation(async ({ data }) => ({ ...destination(null), ...data }));
    createDestination.mockReset().mockResolvedValue(destination(null));
    createSelected.mockReset();
  });

  it.each([
    ["its only connection is broken", [connection(1)], destination(1)],
    [
      "its connection is broken and another one works",
      [connection(1), connection(2, [calendarOf(2, "b@example.com")])],
      destination(1),
    ],
    [
      "it names no connection and one of its type is broken",
      [connection(1), connection(2, [calendarOf(2, "b@example.com")])],
      destination(null),
    ],
    ["its connection was not listed", [connection(2, [calendarOf(2, "b@example.com")])], destination(1)],
    [
      "no connection has a primary calendar",
      [connection(1, [calendarOf(1, "a@example.com", { primary: false })])],
      destination(1),
    ],
  ])("keeps it when %s", async (_name, connections, current) => {
    await run(connections, current);

    expect(updateDestination).not.toHaveBeenCalled();
  });

  it("changes the connection together with the calendar when the calendar was deleted", async () => {
    await run(
      [
        connection(1, [calendarOf(1, "a@example.com", { primary: false })]),
        connection(2, [calendarOf(2, "b@example.com")]),
      ],
      destination(1)
    );

    expect(updateDestination).toHaveBeenCalledWith({
      where: { userId: 1 },
      data: {
        integration: "google_calendar",
        externalId: "b@example.com",
        primaryEmail: "b@example.com",
        credentialId: 2,
        delegationCredentialId: null,
      },
    });
  });

  it("repairs a destination that was emptied", async () => {
    await run([connection(1), connection(2, [calendarOf(2, "b@example.com")])], destination(1, ""));

    expect(updateDestination.mock.calls[0][0].data).toMatchObject({
      externalId: "b@example.com",
      credentialId: 2,
    });
  });

  it("creates no empty destination when the only connection is broken", async () => {
    await run([connection(1)], null);

    expect(createDestination).not.toHaveBeenCalled();
  });

  it.each([
    ["created", null],
    ["replaced", destination(2)],
    ["already there", destination(2, "b@example.com")],
  ])("names the connection of the calendar checked for conflicts when the destination is %s", async (_name, current) => {
    await run([connection(2, [calendarOf(2, "b@example.com")])], current, true);

    expect(createSelected).toHaveBeenCalledWith(
      expect.objectContaining({ externalId: "b@example.com", credentialId: 2 })
    );
  });
});
