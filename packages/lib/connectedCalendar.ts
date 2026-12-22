import prisma from "@calcom/prisma";

/**
 * Will update all the selected calendars with the same userId, integration and externalId including user-level and event-type-level calendars with new credentialId
 */
export async function renewSelectedCalendarCredentialId(
  selectedCalendarWhereUnique: {
    userId: number;
    integration: string;
    externalId: string;
  },
  credentialId: number
): Promise<boolean> /* True if renewed, false if not */ {
  // There could be multiple calendars because same combination could be used across multiple events as event-type-level calendars
  const selectedCalendars = await prisma.selectedCalendar.findMany({
    where: {
      ...selectedCalendarWhereUnique,
      credentialId: null,
      // A delegated calendar has no credential id either, but it still works
      delegationCredentialId: null,
    },
  });

  if (!selectedCalendars.length) return false;

  await prisma.selectedCalendar.updateMany({
    where: {
      id: {
        in: selectedCalendars.map((selectedCalendar) => selectedCalendar.id),
      },
    },
    data: {
      credentialId: credentialId,
    },
  });

  return true;
}

/**
 * After a reconnect, moves the calendars still pointing at a broken connection onto the new one.
 * A broken connection with a calendar checked for conflicts leaves its owner unbookable.
 * Only calendars the new connection can see are moved.
 */
export async function relinkInvalidCalendars({
  userId,
  integration,
  credentialId,
  getCalendars,
}: {
  userId: number;
  integration: string;
  credentialId: number;
  /** Only called when there is a broken connection to repair */
  getCalendars: () => Promise<{ externalId: string; owned: boolean }[]>;
}): Promise<void> {
  const invalid = await prisma.credential.findMany({
    where: { userId, type: integration, invalid: true, id: { not: credentialId } },
    select: { id: true },
  });
  if (!invalid.length) return;

  const staleIds = invalid.map(({ id }) => id);
  const calendars = await getCalendars();

  await prisma.selectedCalendar.updateMany({
    where: {
      userId,
      integration,
      externalId: { in: calendars.map(({ externalId }) => externalId) },
      OR: [{ credentialId: null, delegationCredentialId: null }, { credentialId: { in: staleIds } }],
    },
    data: { credentialId },
  });
  // Bookings are written to these, so only calendars the new connection owns are moved
  await prisma.destinationCalendar.updateMany({
    where: {
      credentialId: { in: staleIds },
      externalId: { in: calendars.filter(({ owned }) => owned).map(({ externalId }) => externalId) },
    },
    data: { credentialId },
  });
}
