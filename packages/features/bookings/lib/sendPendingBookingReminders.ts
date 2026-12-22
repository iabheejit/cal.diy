import dayjs from "@calcom/dayjs";
import { sendOrganizerRequestReminderEmail } from "@calcom/emails/email-manager";
import { EmailNotSentError } from "@calcom/emails/lib/deliverOrThrow";
import { getCalEventResponses } from "@calcom/features/bookings/lib/getCalEventResponses";
import { ReminderMailRepository } from "@calcom/features/bookings/repositories/ReminderMailRepository";
import { getTranslation } from "@calcom/i18n/server";
import { isPrismaObjOrUndefined } from "@calcom/lib/isPrismaObj";
import { parseRecurringEvent } from "@calcom/lib/isRecurringEvent";
import prisma, { bookingMinimalSelect } from "@calcom/prisma";
import { BookingStatus } from "@calcom/prisma/enums";
import type { EventTypeMetadata } from "@calcom/prisma/zod-utils";
import type { CalendarEvent } from "@calcom/types/Calendar";

const REMINDER_INTERVAL_MINUTES = [48 * 60, 24 * 60, 3 * 60];

// Retrying these cannot succeed, so the reminder stays recorded instead of failing every run.
const PERMANENT_SEND_FAILURES = ["EMAILS_DISABLED", "UNDELIVERABLE_ADDRESS"];

async function findPendingBookings(interval: number) {
  const bookings = await prisma.booking.findMany({
    where: {
      status: BookingStatus.PENDING,
      createdAt: {
        lte: dayjs().add(-interval, "minutes").toDate(),
      },
      // Only send reminders if the event hasn't finished
      endTime: { gte: new Date() },
      OR: [
        // no payment required
        {
          payment: { none: {} },
        },
        // paid but awaiting approval
        {
          payment: { some: {} },
          paid: true,
        },
      ],
    },
    select: {
      ...bookingMinimalSelect,
      location: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          username: true,
          locale: true,
          timeZone: true,
          destinationCalendar: true,
          isPlatformManaged: true,
          platformOAuthClients: { select: { id: true, areEmailsEnabled: true } },
        },
      },
      eventType: {
        select: {
          recurringEvent: true,
          bookingFields: true,
          metadata: true,
        },
      },
      responses: true,
      uid: true,
      destinationCalendar: true,
    },
  });

  return bookings.filter(
    (booking) =>
      !booking.user ||
      !booking.user.isPlatformManaged ||
      (booking.user.isPlatformManaged && Boolean(booking.user.platformOAuthClients?.[0]?.areEmailsEnabled))
  );
}

type PendingBooking = Awaited<ReturnType<typeof findPendingBookings>>[number];

async function buildCalendarEvent(booking: PendingBooking): Promise<CalendarEvent | null> {
  const { user } = booking;
  const name = user?.name || user?.username;
  if (!user || !name || !user.timeZone) {
    console.error(`Booking ${booking.id} is missing required properties for booking reminder`);
    return null;
  }

  const tOrganizer = await getTranslation(user.locale ?? "en", "common");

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
  const selectedDestinationCalendar = booking.destinationCalendar || user.destinationCalendar;
  const evt: CalendarEvent = {
    type: booking.title,
    title: booking.title,
    description: booking.description || undefined,
    customInputs: isPrismaObjOrUndefined(booking.customInputs),
    ...getCalEventResponses({
      bookingFields: booking.eventType?.bookingFields ?? null,
      booking,
    }),
    location: booking.location ?? "",
    startTime: booking.startTime.toISOString(),
    endTime: booking.endTime.toISOString(),
    organizer: {
      id: user.id,
      email: booking?.userPrimaryEmail ?? user.email,
      name,
      timeZone: user.timeZone,
      language: { translate: tOrganizer, locale: user.locale ?? "en" },
    },
    attendees: attendeesList,
    uid: booking.uid,
    recurringEvent: parseRecurringEvent(booking.eventType?.recurringEvent),
    destinationCalendar: selectedDestinationCalendar ? [selectedDestinationCalendar] : [],
  };

  return evt;
}

// A second attempt could send a duplicate, or be refused in the same way.
function shouldNotResend(error: EmailNotSentError): boolean {
  if (error.mayHaveBeenAccepted) return true;
  // A refused login (also a 5xx) is a setting that can be corrected.
  return (error.responseCode ?? 0) >= 500 && error.code !== "EAUTH";
}

type ReminderOutcome = "sent" | "skipped" | "undelivered";

async function remindOrganizer(
  repository: ReminderMailRepository,
  booking: PendingBooking,
  interval: number
): Promise<ReminderOutcome> {
  const evt = await buildCalendarEvent(booking);
  if (!evt) return "skipped";

  const reminderId = await repository.claimPendingBookingReminder({
    bookingId: booking.id,
    elapsedMinutes: interval,
  });
  if (reminderId === null) return "skipped";

  try {
    await sendOrganizerRequestReminderEmail(evt, booking?.eventType?.metadata as EventTypeMetadata);
  } catch (error) {
    if (error instanceof EmailNotSentError) {
      if (PERMANENT_SEND_FAILURES.includes(error.code ?? "")) return "skipped";
      if (shouldNotResend(error)) {
        console.error(`Booking reminder for booking ${booking.id} may not have arrived and is not resent`, {
          code: error.code,
          responseCode: error.responseCode,
        });
        return "undelivered";
      }
    }
    // Released after the send failed, so that the next run tries again.
    await repository.delete(reminderId);
    throw error;
  }
  return "sent";
}

export async function sendPendingBookingReminders() {
  const repository = new ReminderMailRepository(prisma);
  const failedBookingIds = new Set<number>();
  let notificationsSent = 0;
  let undelivered = 0;

  for (const interval of REMINDER_INTERVAL_MINUTES) {
    const bookings = await findPendingBookings(interval);
    const reminded = await repository.findRemindedBookingIds({
      bookingIds: bookings.map((booking) => booking.id),
      minElapsedMinutes: interval,
    });

    for (const booking of bookings) {
      // A booking that failed once is left for the next run, not retried at the shorter intervals.
      if (reminded.has(booking.id) || failedBookingIds.has(booking.id)) continue;
      try {
        const outcome = await remindOrganizer(repository, booking, interval);
        if (outcome === "sent") notificationsSent++;
        if (outcome === "undelivered") undelivered++;
      } catch (error) {
        failedBookingIds.add(booking.id);
        console.error(
          `Booking reminder for booking ${booking.id} failed: ${error instanceof Error ? error.message : "Unknown error"}`
        );
      }
    }
  }

  return { notificationsSent, undelivered, failed: failedBookingIds.size };
}
