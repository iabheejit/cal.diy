import { type RevocableToken, revokeOAuthToken } from "@calcom/app-store/_utils/oauth/revokeOAuthToken";
import logger from "@calcom/lib/logger";
import { safeStringify } from "@calcom/lib/safeStringify";
import { prisma } from "@calcom/prisma";

const log = logger.getSubLogger({ prefix: ["features/credentials/lib/revokeCredential"] });

export type RevocableCredential = RevocableToken & {
  id: number;
  userId?: number | null;
  teamId?: number | null;
};

const GOOGLE_CALENDAR = "google_calendar";

// Holiday, group and resource calendars are shared between unrelated accounts; a primary calendar is not
const couldBePrimaryCalendar = (externalId: string | null): externalId is string =>
  !!externalId && externalId.includes("@") && !externalId.endsWith("calendar.google.com");

/**
 * Whether revoking this credential's token could also cut off a connection that stays.
 * A Google account can only be recognised by the calendar ids stored against a credential, and a
 * credential may have none (reconnecting moves them to the new one), so doubt counts as shared.
 */
async function isGoogleGrantShared(
  credential: RevocableCredential,
  deletedIds: number[],
  deletedUserIds: number[]
): Promise<boolean> {
  const where = { integration: GOOGLE_CALENDAR, credentialId: credential.id };
  const [selected, destinations] = await Promise.all([
    prisma.selectedCalendar.findMany({ where, select: { externalId: true } }),
    prisma.destinationCalendar.findMany({ where, select: { externalId: true, primaryEmail: true } }),
  ]);
  const accountIds = [
    ...selected.map(({ externalId }) => externalId),
    ...destinations.flatMap(({ externalId, primaryEmail }) => [externalId, primaryEmail]),
  ].filter(couldBePrimaryCalendar);

  // The same user's other Google connections may be the same account. When this account is unknown,
  // anyone's may be.
  const otherCredential = await prisma.credential.findFirst({
    where: {
      type: GOOGLE_CALENDAR,
      id: { notIn: deletedIds },
      ...(accountIds.length && credential.userId ? { userId: credential.userId } : {}),
    },
    select: { id: true },
  });
  if (otherCredential) return true;
  if (!accountIds.length) return false;

  // SQL never matches NULL with NOT IN, and rows without a credential id still mean the account is in use
  const notBeingDeleted = [{ credentialId: null }, { credentialId: { notIn: deletedIds } }];
  const [otherSelected, otherDestination] = await Promise.all([
    prisma.selectedCalendar.findFirst({
      where: {
        integration: GOOGLE_CALENDAR,
        externalId: { in: accountIds },
        userId: { notIn: deletedUserIds },
        OR: notBeingDeleted,
      },
      select: { id: true },
    }),
    prisma.destinationCalendar.findFirst({
      where: {
        integration: GOOGLE_CALENDAR,
        AND: [
          { OR: [{ externalId: { in: accountIds } }, { primaryEmail: { in: accountIds } }] },
          { OR: notBeingDeleted },
          { OR: [{ userId: null }, { userId: { notIn: deletedUserIds } }] },
        ],
      },
      select: { id: true },
    }),
  ]);
  return !!otherSelected || !!otherDestination;
}

/**
 * Google revokes the grant for the whole Google account, which would also break any other
 * credential connected to it. Returns the ids of credentials that must therefore be left alone.
 */
async function findSharedGoogleGrants(credentials: RevocableCredential[]): Promise<Set<number>> {
  const google = credentials.filter(({ type }) => type === GOOGLE_CALENDAR);
  const deletedIds = google.map(({ id }) => id);
  const deletedUserIds = google.flatMap(({ userId }) => (userId ? [userId] : []));

  try {
    const shared = await Promise.all(
      google.map(async (credential) =>
        (await isGoogleGrantShared(credential, deletedIds, deletedUserIds)) ? [credential.id] : []
      )
    );
    return new Set(shared.flat());
  } catch {
    log.warn("Could not check for shared Google grants", safeStringify({ credentialIds: deletedIds }));
    // Keeping a token is recoverable, disconnecting someone else's calendar is not
    return new Set(deletedIds);
  }
}

const PER_USER_GRANT_TYPES = ["zoho_calendar", "zoom_video"];

/**
 * It is not confirmed whether Zoho and Zoom revoke one token or everything the account granted.
 * Neither credential records which account it is for, so any other connection the same people have
 * counts as sharing it: reconnecting and then removing the old one must not cut off the new one.
 */
async function hasOtherConnectionOfType(
  { type, userId, teamId }: RevocableCredential,
  deletedIds: number[]
): Promise<boolean> {
  const owners = [
    ...(userId ? [{ userId }, { team: { members: { some: { userId } } } }] : []),
    ...(teamId ? [{ teamId }, { user: { teams: { some: { teamId } } } }] : []),
  ];
  if (!owners.length) return true;

  const other = await prisma.credential.findFirst({
    where: { type, id: { notIn: deletedIds }, OR: owners },
    select: { id: true },
  });
  return !!other;
}

async function findSharedPerUserGrants(credentials: RevocableCredential[]): Promise<Set<number>> {
  const deletedIds = credentials.map(({ id }) => id);
  const shared = await Promise.all(
    credentials
      .filter(({ type }) => PER_USER_GRANT_TYPES.includes(type))
      .map(async (credential) => {
        try {
          return (await hasOtherConnectionOfType(credential, deletedIds)) ? [credential.id] : [];
        } catch {
          log.warn(
            "Could not check for another connection of the same type",
            safeStringify({ credentialId: credential.id, type: credential.type })
          );
          return [credential.id];
        }
      })
  );
  return new Set(shared.flat());
}

/**
 * Call this BEFORE deleting the rows, because the selected calendars it reads are deleted with them.
 * Call the returned function only AFTER the delete has succeeded. Neither step throws.
 * Pass every credential being deleted together, so they don't count as sharing a grant with each other.
 */
export async function prepareCredentialRevocation(
  credentials: RevocableCredential[]
): Promise<() => Promise<void>> {
  const [sharedGoogle, sharedPerUser] = await Promise.all([
    findSharedGoogleGrants(credentials),
    findSharedPerUserGrants(credentials),
  ]);

  return async () => {
    await Promise.all(
      credentials.filter(({ id }) => !sharedGoogle.has(id) && !sharedPerUser.has(id)).map(revokeOAuthToken)
    );
  };
}
