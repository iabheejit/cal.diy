import dayjs from "@calcom/dayjs";

const DATE_TIME = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z|[+-]\d{2}:?\d{2})?$/;
const DATE_ONLY = /^(\d{4})(\d{2})(\d{2})Z?$/;

export const isZohoDateOnly = (value: string) => DATE_ONLY.test(value);

/** `timeZone` applies only when the value carries no offset of its own. Returns null if unreadable. */
export function parseZohoDateTime(value: string, timeZone?: string): Date | null {
  const match = DATE_TIME.exec(value);
  if (!match) return null;

  const [, year, month, day, hour, minute, second, offset] = match;
  const local = `${year}-${month}-${day}T${hour}:${minute}:${second}`;
  if (!offset) {
    return timeZone ? dayjs.tz(local, timeZone).toDate() : null;
  }
  const isoOffset = offset === "Z" ? "Z" : `${offset.slice(0, 3)}:${offset.slice(-2)}`;
  return new Date(`${local}${isoOffset}`);
}

/** Midnight at the start of the given `YYYYMMDD` date, `daysLater` days on, in `timeZone`. */
export function parseZohoDate(value: string, timeZone: string, daysLater = 0): Date | null {
  const match = DATE_ONLY.exec(value.slice(0, 8));
  if (!match) return null;

  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + daysLater));
  return dayjs.tz(date.toISOString().slice(0, 10), timeZone).toDate();
}
