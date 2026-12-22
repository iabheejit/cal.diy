import prismock from "@calcom/testing/lib/__mocks__/prisma";
import { beforeEach, describe, expect, it } from "vitest";
import { relinkInvalidCalendars, renewSelectedCalendarCredentialId } from "./connectedCalendar";

const calendar = { userId: 1, integration: "google_calendar", externalId: "host@example.com" };

describe("a delegated calendar, which has no credential id either", () => {
  beforeEach(async () => {
    await prismock.selectedCalendar.deleteMany();
    await prismock.credential.deleteMany();
    await prismock.selectedCalendar.createMany({
      data: [
        { ...calendar, eventTypeId: 1, credentialId: null, delegationCredentialId: "delegation" },
        { ...calendar, eventTypeId: 2, credentialId: null, delegationCredentialId: null },
      ],
    });
  });

  const owners = async () =>
    (await prismock.selectedCalendar.findMany()).map((row) => [row.delegationCredentialId, row.credentialId]);
  const onlyUnownedMoved = [
    ["delegation", null],
    [null, 9],
  ];

  it("is not claimed when a connection is renewed", async () => {
    await expect(renewSelectedCalendarCredentialId(calendar, 9)).resolves.toBe(true);

    expect(await owners()).toEqual(onlyUnownedMoved);
  });

  it("is not claimed when a broken connection is replaced", async () => {
    await prismock.credential.create({
      data: { id: 8, type: calendar.integration, key: {}, userId: 1, invalid: true },
    });

    await relinkInvalidCalendars({
      userId: 1,
      integration: calendar.integration,
      credentialId: 9,
      getCalendars: async () => [{ externalId: calendar.externalId, owned: true }],
    });

    expect(await owners()).toEqual(onlyUnownedMoved);
  });
});
