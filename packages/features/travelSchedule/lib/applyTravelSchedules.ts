import dayjs from "@calcom/dayjs";
import { TravelScheduleRepository } from "@calcom/features/travelSchedule/repositories/TravelScheduleRepository";
import type { PrismaClient } from "@calcom/prisma";

type TravelSchedule = Awaited<ReturnType<TravelScheduleRepository["findStartingBefore"]>>[number];

/** Applies or reverts one trip. Returns whether the user's time zone changed. */
async function applyTravelSchedule(
  repository: TravelScheduleRepository,
  travelSchedule: TravelSchedule
): Promise<boolean> {
  const { id, userId, startDate, endDate, timeZone, prevTimeZone } = travelSchedule;
  const userTimeZone = await repository.findUserTimeZone(userId);
  const offset = dayjs().tz(userTimeZone).utcOffset();
  // Trip dates are whole days in the user's time zone, stored as if they were UTC.
  const hasStarted = !dayjs.utc().isBefore(dayjs(startDate).subtract(offset, "minute"));
  const hasEnded = Boolean(endDate) && !dayjs.utc().isBefore(dayjs(endDate).subtract(offset, "minute"));

  if (hasEnded) {
    const current = await repository.findById(id);
    if (!(await repository.delete(id)) || !current?.prevTimeZone) return false;
    await repository.setUserTimeZone(userId, current.prevTimeZone);
    return true;
  }

  if (!hasStarted || prevTimeZone) return false;

  // A trip without an end date is permanent, so nothing is kept to revert to.
  const claimed = endDate ? await repository.savePrevTimeZone(id, userTimeZone) : await repository.delete(id);
  if (!claimed) return false;

  await repository.setUserTimeZone(userId, timeZone);
  return true;
}

export async function applyTravelSchedules(prisma: PrismaClient) {
  const travelSchedules = await new TravelScheduleRepository(prisma).findStartingBefore(
    dayjs.utc().add(1, "day").toDate()
  );
  let timeZonesChanged = 0;
  let failed = 0;

  for (const travelSchedule of travelSchedules) {
    try {
      const changed = await prisma.$transaction((tx) =>
        applyTravelSchedule(new TravelScheduleRepository(tx), travelSchedule)
      );
      if (changed) timeZonesChanged++;
    } catch (error) {
      failed++;
      console.error(
        `Travel schedule ${travelSchedule.id} failed: ${error instanceof Error ? error.message : "Unknown error"}`
      );
    }
  }

  return { timeZonesChanged, failed };
}
