import short from "short-uuid";
import { v4 as uuidv4 } from "uuid";

// Part of the stored identity of every booking, so it must not follow a rename of the app. CalendarSyncService
// recognises our own events by it, and an app name with a space would not be a valid suffix.
const ICAL_UID_SUFFIX = "Cal.diy";

/**
 * This function returns the iCalUID if a uid is passed or if it is present in the event that is passed
 * @param uid - the uid of the event
 * @param event - an event that already has an iCalUID or one that has a uid
 * @param defaultToEventUid - if true, will default to the event.uid if present
 *
 * @returns the iCalUID whether already present or generated
 */
const getICalUID = ({
  uid,
  event,
  defaultToEventUid,
  attendeeId,
}: {
  uid?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  event?: { iCalUID?: string | null; uid?: string | null; [key: string]: any };
  defaultToEventUid?: boolean;
  attendeeId?: number;
}) => {
  if (event?.iCalUID) return event.iCalUID;

  if (defaultToEventUid && event?.uid) return `${event.uid}@${ICAL_UID_SUFFIX}`;

  if (uid) return `${uid}@${ICAL_UID_SUFFIX}`;

  const translator = short();

  uid = translator.fromUUID(uuidv4());
  return `${uid}${attendeeId ? `${attendeeId}` : ""}@${ICAL_UID_SUFFIX}`;
};

export default getICalUID;
