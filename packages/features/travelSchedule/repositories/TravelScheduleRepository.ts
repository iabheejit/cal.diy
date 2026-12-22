import type { PrismaTransaction } from "@calcom/prisma";
import { prisma } from "@calcom/prisma";

const travelScheduleSelect = {
  id: true,
  userId: true,
  startDate: true,
  endDate: true,
  timeZone: true,
  prevTimeZone: true,
};

export class TravelScheduleRepository {
  constructor(private readonly prismaClient: PrismaTransaction) {}

  static async findTravelSchedulesByUserId(userId: number) {
    const allTravelSchedules = await prisma.travelSchedule.findMany({
      where: {
        userId,
      },
      select: {
        id: true,
        startDate: true,
        endDate: true,
        timeZone: true,
      },
    });

    return allTravelSchedules;
  }

  async findStartingBefore(date: Date) {
    return this.prismaClient.travelSchedule.findMany({
      where: { startDate: { lte: date } },
      orderBy: { startDate: "asc" },
      select: travelScheduleSelect,
    });
  }

  async findById(id: number) {
    return this.prismaClient.travelSchedule.findFirst({ where: { id }, select: travelScheduleSelect });
  }

  /** Returns false when the trip was already applied or removed. */
  async savePrevTimeZone(id: number, prevTimeZone: string): Promise<boolean> {
    const { count } = await this.prismaClient.travelSchedule.updateMany({
      where: { id, prevTimeZone: null },
      data: { prevTimeZone },
    });
    return count === 1;
  }

  /** Returns false when the trip was already removed. */
  async delete(id: number): Promise<boolean> {
    const { count } = await this.prismaClient.travelSchedule.deleteMany({ where: { id } });
    return count === 1;
  }

  async findUserTimeZone(userId: number): Promise<string> {
    const user = await this.prismaClient.user.findUniqueOrThrow({
      where: { id: userId },
      select: { timeZone: true },
    });
    return user.timeZone;
  }

  /** Moves the user and their default schedule to `timeZone`. */
  async setUserTimeZone(userId: number, timeZone: string): Promise<void> {
    const { defaultScheduleId } = await this.prismaClient.user.update({
      where: { id: userId },
      data: { timeZone },
      select: { defaultScheduleId: true },
    });

    let scheduleId = defaultScheduleId;
    if (!scheduleId) {
      const schedule = await this.prismaClient.schedule.findFirst({
        where: { userId },
        select: { id: true },
      });
      if (!schedule) return;
      scheduleId = schedule.id;
      await this.prismaClient.user.update({
        where: { id: userId },
        data: { defaultScheduleId: scheduleId },
        select: { id: true },
      });
    }

    await this.prismaClient.schedule.updateMany({ where: { id: scheduleId }, data: { timeZone } });
  }
}
