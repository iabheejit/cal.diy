import { addEventTypesToDb, mockNoTranslations } from "@calcom/testing/lib/bookingScenario/bookingScenario";
import { PrismaAppRepository } from "@calcom/features/apps/repository/PrismaAppRepository";
import { DestinationCalendarRepository } from "@calcom/features/calendars/repositories/DestinationCalendarRepository";
import { CredentialRepository } from "@calcom/features/credentials/repositories/CredentialRepository";
import { EventTypeRepository } from "@calcom/features/eventtypes/repositories/eventTypeRepository";
import { UserRepository } from "@calcom/features/users/repositories/UserRepository";
import { prisma } from "@calcom/prisma";
import { beforeEach, describe, expect, test } from "vitest";

const testUser = {
  email: "test@test.com",
  username: "test-user",
  organizationId: null,
};

const setupCredential = async (credentialInput) => {
  const exampleCredential = {
    id: 123,
    type: "test-credential",
    appId: "test-credential",
    userId: null,
    teamId: null,
  };

  return await CredentialRepository.create({ ...exampleCredential, ...credentialInput });
};

describe("deleteCredential", () => {
  beforeEach(async () => {
    mockNoTranslations();
  });

  describe("individual credentials", () => {
    test("Delete video credential", async () => {
      const handleDeleteCredential = (await import("./handleDeleteCredential")).default;

      const user = await new UserRepository(prisma).create({
        ...testUser,
      });

      await addEventTypesToDb([
        {
          id: 1,
          userId: user.id,
          locations: [{ type: "integrations:zoom" }],
        },
        {
          id: 2,
          userId: user.id,
          locations: [{ type: "integrations:msteams" }],
        },
      ]);

      await PrismaAppRepository.seedApp("zoomvideo");
      await prisma.app.create({
        data: { slug: "daily-video", dirName: "dailyvideo", enabled: true, keys: { api_key: "key" } },
      });

      await setupCredential({ userId: user.id, type: "zoom_video", appId: "zoom" });

      await handleDeleteCredential({ userId: user.id, userMetadata: user.metadata, credentialId: 123 });
      const eventTypeRepo = new EventTypeRepository(prisma);
      const eventTypeQuery = await eventTypeRepo.findAllByUserId({ userId: user.id });

      // Ensure that the event type with the deleted app was converted back to daily
      const changedEventType = eventTypeQuery.find((eventType) => eventType.id === 1)?.locations;
      expect(changedEventType).toBeDefined();
      expect(changedEventType![0]).toEqual({ type: "integrations:daily" });

      const nonChangedEventType = eventTypeQuery.find((eventType) => eventType.id === 2)?.locations;
      expect(nonChangedEventType).toBeDefined();
      expect(nonChangedEventType![0]).toEqual({ type: "integrations:msteams" });
    });
    test("Delete video credential when Cal Video has no keys", async () => {
      const handleDeleteCredential = (await import("./handleDeleteCredential")).default;

      const user = await new UserRepository(prisma).create({
        ...testUser,
      });

      await addEventTypesToDb([{ id: 1, userId: user.id, locations: [{ type: "integrations:zoom" }] }]);
      await PrismaAppRepository.seedApp("zoomvideo");
      await setupCredential({ userId: user.id, type: "zoom_video", appId: "zoom" });

      await handleDeleteCredential({ userId: user.id, userMetadata: user.metadata, credentialId: 123 });

      const [eventType] = await new EventTypeRepository(prisma).findAllByUserId({ userId: user.id });
      expect(eventType.locations).toEqual([]);
    });
    test("Delete calendar credential", async () => {
      const handleDeleteCredential = (await import("./handleDeleteCredential")).default;

      const user = await new UserRepository(prisma).create({
        ...testUser,
      });

      const eventTypes = await addEventTypesToDb([
        {
          id: 1,
          userId: testUser.id,
        },
      ]);

      await PrismaAppRepository.seedApp("googlecalendar");

      const credential = await setupCredential({
        userId: user.id,
        type: "google_calendar",
        appId: "google-calendar",
      });

      await DestinationCalendarRepository.create({
        id: 1,
        integration: "google_calendar",
        externalId: "test@google.com",
        primaryId: "test@google.com",
        userId: user.id,
        credentialId: credential.id,
      });

      await DestinationCalendarRepository.create({
        id: 2,
        integration: "google_calendar",
        externalId: "test@google.com",
        primaryId: "test@google.com",
        eventTypeId: eventTypes[0].id,
        credentialId: credential.id,
      });

      const userCalendar = await DestinationCalendarRepository.getByUserId(user.id);
      expect(userCalendar).toBeDefined();

      const eventTypeCalendar = await DestinationCalendarRepository.getByEventTypeId(eventTypes[0].id);
      expect(eventTypeCalendar).toBeDefined();

      await handleDeleteCredential({ userId: user.id, userMetadata: user.metadata, credentialId: 123 });

      const userCalendarAfter = await DestinationCalendarRepository.getByUserId(user.id);
      expect(userCalendarAfter).toBeNull();

      const eventTypeCalendarAfter = await DestinationCalendarRepository.getByEventTypeId(eventTypes[0].id);
      expect(eventTypeCalendarAfter).toBeNull();
    });

    describe("event type destination calendars", () => {
      const setup = async ({ withWorkingConnection }: { withWorkingConnection: boolean }) => {
        const user = await new UserRepository(prisma).create({ ...testUser });
        await addEventTypesToDb([1, 2, 3].map((id) => ({ id, userId: user.id })));
        await PrismaAppRepository.seedApp("googlecalendar");
        const google = { userId: user.id, type: "google_calendar", appId: "google-calendar" };
        await setupCredential({ ...google, invalid: true });
        if (withWorkingConnection) await setupCredential({ ...google, id: 124 });

        const row = { integration: "google_calendar", externalId: "a@google.com" };
        const add = (eventTypeId: number, credentialId: number | null) =>
          prisma.destinationCalendar.create({ data: { ...row, eventTypeId, credentialId } });
        await add(1, withWorkingConnection ? 124 : 123);
        await add(2, null);
        await prisma.destinationCalendar.create({
          data: { ...row, eventTypeId: 3, credentialId: null, delegationCredentialId: "delegation-1" },
        });

        const handleDeleteCredential = (await import("./handleDeleteCredential")).default;
        await handleDeleteCredential({ userId: user.id, userMetadata: user.metadata, credentialId: 123 });
        const rows = await prisma.destinationCalendar.findMany();
        return rows.map((calendar) => calendar.eventTypeId).sort();
      };

      test("keeps those of the working connection when the broken one is removed", async () => {
        expect(await setup({ withWorkingConnection: true })).toEqual([1, 2, 3]);
      });

      test("removes those of the last connection, keeping delegated ones", async () => {
        expect(await setup({ withWorkingConnection: false })).toEqual([3]);
      });
    });

    // TODO: Add test for payment apps
    // TODO: Add test for event type apps
  });
});
