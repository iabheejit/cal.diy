import { HttpError } from "@calcom/lib/http-error";

type SeriesItem = { eventTypeId?: number | null; eventTypeSlug?: string | null };

/**
 * Runs before any occurrence is booked. The occurrences come from the client, so the shape of the
 * list is checked here instead of trusting the booker to have built it.
 */
export function assertValidRecurringSeriesShape(data: unknown): void {
  if (!Array.isArray(data) || data.length === 0) {
    throw new HttpError({ statusCode: 400, message: "recurring_booking_requires_occurrences" });
  }

  const [first, ...rest] = data as (SeriesItem | null)[];
  if (!first || typeof first !== "object") {
    throw new HttpError({ statusCode: 400, message: "recurring_booking_requires_occurrences" });
  }

  const hasDifferentEventType = rest.some(
    (item) =>
      !item ||
      typeof item !== "object" ||
      item.eventTypeId !== first.eventTypeId ||
      item.eventTypeSlug !== first.eventTypeSlug
  );
  if (hasDifferentEventType) {
    throw new HttpError({ statusCode: 400, message: "recurring_booking_mixed_event_types" });
  }
}

/**
 * Checked against the event type that was actually resolved, so dynamic and slug based bookings are
 * covered as well. recurringCount is client supplied and ends up in the organizer's calendar rule
 * and the emails, so it is bounded even when no list of dates accompanies it.
 * Non recurring event types allow a series of exactly one.
 */
export function assertRecurringSeriesWithinEventTypeCount({
  occurrences,
  recurringCount,
  recurringEvent,
}: {
  occurrences?: number;
  recurringCount?: unknown;
  recurringEvent: { count?: number | null } | null | undefined;
}) {
  const allowed = recurringEvent?.count ?? 1;
  if (recurringCount !== undefined && recurringCount !== null) {
    if (typeof recurringCount !== "number" || !Number.isInteger(recurringCount) || recurringCount < 1) {
      throw new HttpError({
        statusCode: 400,
        message: "recurring_booking_exceeds_event_type_count",
      });
    }
  }
  const requested = Math.max(occurrences ?? 0, typeof recurringCount === "number" ? recurringCount : 0);
  if (requested > allowed) {
    throw new HttpError({
      statusCode: 400,
      message: "recurring_booking_exceeds_event_type_count",
    });
  }
}
