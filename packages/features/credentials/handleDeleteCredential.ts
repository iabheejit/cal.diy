import { getCalendar } from "@calcom/app-store/_utils/getCalendar";
import { appStoreMetadata } from "@calcom/app-store/appStoreMetaData";
import { isCalVideoAvailable } from "@calcom/app-store/dailyvideo/lib/isCalVideoAvailable";
import { DailyLocationType } from "@calcom/app-store/locations";
import {
  type EventTypeAppMetadataSchema,
  eventTypeAppMetadataOptionalSchema,
  eventTypeMetaDataSchemaWithTypedApps,
} from "@calcom/app-store/zod-utils";
import { sendCancelledEmailsAndSMS } from "@calcom/emails/email-manager";
import { getCalEventResponses } from "@calcom/features/bookings/lib/getCalEventResponses";
import { deletePayment } from "@calcom/features/bookings/lib/payment/deletePayment";
import { prepareCredentialRevocation } from "@calcom/features/credentials/lib/revokeCredential";
import { deleteWebhookScheduledTriggers } from "@calcom/features/webhooks/lib/scheduleTrigger";
import { getTranslation } from "@calcom/i18n/server";
import { buildNonDelegationCredential } from "@calcom/lib/delegationCredential";
import { isPrismaObjOrUndefined } from "@calcom/lib/isPrismaObj";
import { parseRecurringEvent } from "@calcom/lib/isRecurringEvent";
import logger from "@calcom/lib/logger";
import { getLoggableError } from "@calcom/lib/piiFreeData";
import { safeStringify } from "@calcom/lib/safeStringify";
import { bookingMinimalSelect, prisma } from "@calcom/prisma";
import type { Prisma } from "@calcom/prisma/client";
import { AppCategories, BookingStatus } from "@calcom/prisma/enums";
import { credentialForCalendarServiceSelect } from "@calcom/prisma/selects/credential";
import type { EventTypeMetadata } from "@calcom/prisma/zod-utils";
import { EventTypeMetaDataSchema, userMetadata as userMetadataSchema } from "@calcom/prisma/zod-utils";
import z from "zod";

const log = logger.getSubLogger({ prefix: ["features/credentials/handleDeleteCredential"] });

type App = {
  slug: string;
  categories: AppCategories[];
  dirName: string;
} | null;

const isVideoOrConferencingApp = (app: App) =>
  app?.categories.includes(AppCategories.video) || app?.categories.includes(AppCategories.conferencing);

const getRemovedIntegrationNameFromAppSlug = (slug: string) =>
  slug === "msteams" ? "office365_video" : slug.split("-")[0];

const locationsSchema = z.array(z.object({ type: z.string() }));
type TlocationsSchema = z.infer<typeof locationsSchema>;

/**
 * The rows that name the credential are deleted with it. A row that names none is only kept while a
 * remaining connection can still read it, because otherwise it would block every booking.
 */
async function removeUnusedSelectedCalendars({
  credential,
  userId,
  teamId,
}: {
  credential: { id: number; type: string };
  userId: number;
  teamId?: number;
}) {
  const unowned = {
    userId,
    integration: credential.type,
    credentialId: null,
    delegationCredentialId: null,
  };
  const remaining = await prisma.credential.findMany({
    where: {
      id: { not: credential.id },
      type: credential.type,
      OR: [{ userId }, ...(teamId ? [{ teamId }] : [])],
    },
    select: credentialForCalendarServiceSelect,
  });
  if (!remaining.length) {
    await prisma.selectedCalendar.deleteMany({ where: unowned });
    return;
  }

  const hasUnowned = await prisma.selectedCalendar.findFirst({ where: unowned, select: { id: true } });
  if (!hasUnowned) return;

  const listings = await Promise.all(
    remaining.map(async (connection) => {
      if (connection.invalid) return null;
      const calendar = await getCalendar(buildNonDelegationCredential(connection), "none");
      return (await calendar?.listCalendars()) ?? null;
    })
  ).catch(() => [null]);

  const listedIds: string[] = [];
  for (const listing of listings) {
    // The row may belong to a connection that cannot be read now. The calendar settings show that
    // connection as broken, and the user can turn the calendar off there.
    if (!listing) {
      log.warn(
        "Keeping selected calendars that a broken connection may own",
        safeStringify({ userId, integration: credential.type })
      );
      return;
    }
    listedIds.push(...listing.map(({ externalId }) => externalId));
  }

  await prisma.selectedCalendar.deleteMany({ where: { ...unowned, externalId: { notIn: listedIds } } });
}

const handleDeleteCredential = async ({
  userId,
  userMetadata,
  credentialId,
  teamId,
}: {
  userId: number;
  userMetadata?: Prisma.JsonValue;
  credentialId: number;
  teamId?: number;
}) => {
  const credential = await prisma.credential.findFirst({
    where: {
      id: credentialId,
      ...(teamId ? { teamId } : { userId }),
    },
    select: {
      ...credentialForCalendarServiceSelect,
      app: {
        select: {
          slug: true,
          categories: true,
          dirName: true,
        },
      },
    },
  });

  if (!credential) {
    throw new Error("Credential not found");
  }

  const eventTypes = await prisma.eventType.findMany({
    where: {
      OR: [
        {
          ...(teamId ? { teamId } : { userId }),
        },
        // for managed events
        // Without a teamId the filter would be empty and could reach other users' managed events
        ...(teamId ? [{ parent: { teamId } }] : []),
      ],
    },
    select: {
      id: true,
      locations: true,
      destinationCalendar: {
        select: {
          id: true,
          integration: true,
          credentialId: true,
          delegationCredentialId: true,
        },
      },
      price: true,
      currency: true,
      metadata: true,
    },
  });

  const isCalendarCredential = !!credential.app?.categories.includes(AppCategories.calendar);
  // Rows without a credentialId aren't tied to a connection, so another working one may still be using them
  const hasOtherConnection =
    isCalendarCredential &&
    !!(await prisma.credential.findFirst({
      where: {
        id: { not: credential.id },
        type: credential.type,
        ...(teamId ? { teamId } : { userId }),
        OR: [{ invalid: false }, { invalid: null }],
      },
      select: { id: true },
    }));

  // TODO: Improve this uninstallation cleanup per event by keeping a relation of EventType to App which has the data.
  for (const eventType of eventTypes) {
    // If it's a video, replace the location with Cal video
    if (eventType.locations && isVideoOrConferencingApp(credential.app)) {
      // Find the user's event types

      const integrationQuery = getRemovedIntegrationNameFromAppSlug(credential.app?.slug ?? "");

      // Check if the event type uses the deleted integration

      // To avoid type errors, need to stringify and parse JSON to use array methods
      const locations = locationsSchema.parse(eventType.locations);

      // Without a working Cal Video the location is only removed, so bookings aren't labelled with it
      const canAddDailyVideo =
        !locations.some((location) => location.type.includes(DailyLocationType)) &&
        (await isCalVideoAvailable());

      const updatedLocations: TlocationsSchema = locations.reduce((acc: TlocationsSchema, location) => {
        if (location.type.includes(integrationQuery)) {
          if (canAddDailyVideo) acc.push({ type: DailyLocationType });
        } else {
          acc.push(location);
        }
        return acc;
      }, []);

      await prisma.eventType.update({
        where: {
          id: eventType.id,
        },
        data: {
          locations: updatedLocations,
        },
      });
    }

    // If it's a calendar, remove the destination calendar from the event type
    const usesRemovedConnection =
      eventType.destinationCalendar?.credentialId === credential.id ||
      (!hasOtherConnection &&
        eventType.destinationCalendar?.credentialId === null &&
        !eventType.destinationCalendar.delegationCredentialId &&
        eventType.destinationCalendar.integration === credential.type);

    if (isCalendarCredential && usesRemovedConnection) {
      const destinationCalendar = await prisma.destinationCalendar.findUnique({
        where: {
          id: eventType.destinationCalendar?.id,
        },
      });

      if (destinationCalendar) {
        await prisma.destinationCalendar.delete({
          where: {
            id: destinationCalendar.id,
          },
        });
      }
    }

    if (credential.app?.categories.includes(AppCategories.crm)) {
      const metadata = EventTypeMetaDataSchema.parse(eventType.metadata);
      const appSlugToDelete = credential.app?.slug;
      const apps = eventTypeAppMetadataOptionalSchema.parse(metadata?.apps);
      if (appSlugToDelete) {
        const appMetadata = removeAppFromEventTypeMetadata(appSlugToDelete, {
          apps,
        });

        await prisma.$transaction(async () => {
          await prisma.eventType.update({
            where: {
              id: eventType.id,
            },
            data: {
              hidden: true,
              metadata: {
                ...metadata,
                apps: {
                  ...appMetadata,
                },
              },
            },
          });
        });
      }
    }

    // If it's a payment, hide the event type and set the price to 0. Also cancel all pending bookings
    if (credential.app?.categories.includes(AppCategories.payment)) {
      const metadata = EventTypeMetaDataSchema.parse(eventType.metadata);
      const appSlug = credential.app?.slug;
      if (appSlug) {
        const apps = eventTypeAppMetadataOptionalSchema.parse(metadata?.apps);
        const appMetadata = removeAppFromEventTypeMetadata(appSlug, {
          apps,
        });

        await prisma.$transaction(async () => {
          await prisma.eventType.update({
            where: {
              id: eventType.id,
            },
            data: {
              hidden: true,
              metadata: {
                ...metadata,
                apps: {
                  ...appMetadata,
                },
              },
            },
          });

          // Only cancel unpaid pending bookings that:
          // 1. Are in the future (startTime > now) - don't cancel old bookings
          // 2. Have failed payments associated with the payment app being deleted
          const unpaidBookings = await prisma.booking.findMany({
            where: {
              userId: userId,
              eventTypeId: eventType.id,
              status: "PENDING",
              paid: false,
              startTime: {
                gt: new Date(),
              },
              payment: {
                some: {
                  appId: credential.appId,
                  success: false,
                },
              },
            },
            select: {
              ...bookingMinimalSelect,
              recurringEventId: true,
              userId: true,
              responses: true,
              user: {
                select: {
                  id: true,
                  credentials: true,
                  email: true,
                  timeZone: true,
                  name: true,
                  destinationCalendar: true,
                  locale: true,
                  profiles: {
                    select: {
                      organizationId: true,
                    },
                  },
                },
              },
              location: true,
              references: {
                select: {
                  uid: true,
                  type: true,
                  externalCalendarId: true,
                },
              },
              payment: true,
              paid: true,
              eventType: {
                select: {
                  recurringEvent: true,
                  title: true,
                  bookingFields: true,
                  seatsPerTimeSlot: true,
                  seatsShowAttendees: true,
                  eventName: true,
                  hideOrganizerEmail: true,
                  team: {
                    select: {
                      id: true,
                      name: true,
                    },
                  },
                  metadata: true,
                },
              },
              uid: true,
              eventTypeId: true,
              destinationCalendar: true,
            },
          });

          const unpaidBookingsIds = unpaidBookings.map((booking) => booking.id);
          const unpaidBookingsPaymentIds = unpaidBookings.flatMap((booking) =>
            booking.payment.map((payment) => payment.id)
          );
          await prisma.booking.updateMany({
            where: {
              id: {
                in: unpaidBookingsIds,
              },
            },
            data: {
              status: BookingStatus.CANCELLED,
              cancellationReason: "Payment method removed",
            },
          });
          for (const paymentId of unpaidBookingsPaymentIds) {
            await deletePayment(paymentId, credential);
          }
          await prisma.payment.deleteMany({
            where: {
              id: {
                in: unpaidBookingsPaymentIds,
              },
            },
          });
          await prisma.attendee.deleteMany({
            where: {
              bookingId: {
                in: unpaidBookingsIds,
              },
            },
          });
          await prisma.bookingReference.updateMany({
            where: {
              bookingId: {
                in: unpaidBookingsIds,
              },
            },
            data: { deleted: true },
          });
          for (const booking of unpaidBookings) {
            const attendeesListPromises = booking.attendees.map(async (attendee) => {
              return {
                name: attendee.name,
                email: attendee.email,
                timeZone: attendee.timeZone,
                language: {
                  translate: await getTranslation(attendee.locale ?? "en", "common"),
                  locale: attendee.locale ?? "en",
                },
              };
            });

            const attendeesList = await Promise.all(attendeesListPromises);
            const tOrganizer = await getTranslation(booking?.user?.locale ?? "en", "common");
            await sendCancelledEmailsAndSMS(
              {
                type: booking?.eventType?.title as string,
                title: booking.title,
                description: booking.description,
                customInputs: isPrismaObjOrUndefined(booking.customInputs),
                ...getCalEventResponses({
                  bookingFields: booking.eventType?.bookingFields ?? null,
                  booking,
                }),
                startTime: booking.startTime.toISOString(),
                endTime: booking.endTime.toISOString(),
                organizer: {
                  email: booking?.userPrimaryEmail ?? (booking?.user?.email as string),
                  name: booking?.user?.name ?? "Nameless",
                  timeZone: booking?.user?.timeZone as string,
                  language: { translate: tOrganizer, locale: booking?.user?.locale ?? "en" },
                },
                attendees: attendeesList,
                uid: booking.uid,
                recurringEvent: parseRecurringEvent(booking.eventType?.recurringEvent),
                location: booking.location,
                destinationCalendar: booking.destinationCalendar
                  ? [booking.destinationCalendar]
                  : booking.user?.destinationCalendar
                    ? [booking.user?.destinationCalendar]
                    : [],
                cancellationReason: "Payment method removed by organizer",
                seatsPerTimeSlot: booking.eventType?.seatsPerTimeSlot,
                seatsShowAttendees: booking.eventType?.seatsShowAttendees,
                hideOrganizerEmail: booking.eventType?.hideOrganizerEmail,
                team: booking.eventType?.team
                  ? {
                      name: booking.eventType.team.name,
                      id: booking.eventType.team.id,
                      members: [],
                    }
                  : undefined,
                organizationId: booking.user?.profiles?.[0]?.organizationId ?? null,
              },
              {
                eventName: booking?.eventType?.eventName,
              },
              booking?.eventType?.metadata as EventTypeMetadata
            );
          }
        });
      }
    } else if (
      appStoreMetadata[credential.app?.slug as keyof typeof appStoreMetadata]?.extendsFeature === "EventType"
    ) {
      const metadata = eventTypeMetaDataSchemaWithTypedApps.parse(eventType.metadata);
      const appSlug = credential.app?.slug;
      if (appSlug) {
        await prisma.eventType.update({
          where: {
            id: eventType.id,
          },
          data: {
            hidden: true,
            metadata: {
              ...metadata,
              apps: {
                ...metadata?.apps,
                [appSlug]: undefined,
              },
            },
          },
        });
      }
    }
  }

  // if zapier or make get disconnected, delete its apiKey, delete its webhooks and cancel all scheduled jobs
  if (credential.app?.slug === "zapier" || credential.app?.slug === "make") {
    const ownerFilter = teamId ? { teamId } : { userId };
    await prisma.apiKey.deleteMany({
      where: {
        ...ownerFilter,
        appId: credential.app.slug,
      },
    });
    await prisma.webhook.deleteMany({
      where: {
        ...ownerFilter,
        appId: credential.app.slug,
      },
    });

    deleteWebhookScheduledTriggers({
      appId: credential.appId,
      userId: teamId ? undefined : userId,
      teamId,
    });
  }

  let metadata = userMetadataSchema.parse(userMetadata);

  if (credential.app?.slug === metadata?.defaultConferencingApp?.appSlug) {
    metadata = {
      ...metadata,
      defaultConferencingApp: undefined,
    };
    await prisma.user.update({
      where: {
        id: userId,
      },
      data: {
        metadata,
      },
    });
  }

  // Prepared before any selected calendar is removed, because the shared Google grant check reads them
  const revokeTokens = await prepareCredentialRevocation([credential]);

  if (isCalendarCredential) {
    try {
      await removeUnusedSelectedCalendars({ credential, userId, teamId });
    } catch (error) {
      log.warn(
        `Error deleting selected calendars for userId: ${userId} integration: ${credential.type}`,
        safeStringify(getLoggableError(error))
      );
    }
  }

  // Validated that credential is user's above
  await prisma.credential.delete({
    where: {
      id: credentialId,
    },
  });

  await revokeTokens();
};

const removeAppFromEventTypeMetadata = (
  appSlugToDelete: string,
  eventTypeMetadata: {
    apps: z.infer<typeof eventTypeAppMetadataOptionalSchema>;
  }
) => {
  const appMetadata = eventTypeMetadata?.apps
    ? Object.entries(eventTypeMetadata.apps).reduce(
        (filteredApps, [appName, appData]) => {
          if (appName !== appSlugToDelete) {
            (filteredApps as Record<string, unknown>)[appName] = appData;
          }
          return filteredApps;
        },
        {} as z.infer<typeof EventTypeAppMetadataSchema>
      )
    : {};

  return appMetadata;
};

export default handleDeleteCredential;
