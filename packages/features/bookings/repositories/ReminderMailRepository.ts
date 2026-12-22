import type { PrismaClient } from "@calcom/prisma";
import { BookingStatus, ReminderType } from "@calcom/prisma/enums";

export class ReminderMailRepository {
  constructor(private readonly prismaClient: PrismaClient) {}

  async findRemindedBookingIds({
    bookingIds,
    minElapsedMinutes,
  }: {
    bookingIds: number[];
    minElapsedMinutes: number;
  }): Promise<Set<number>> {
    const reminders = await this.prismaClient.reminderMail.findMany({
      where: {
        reminderType: ReminderType.PENDING_BOOKING_CONFIRMATION,
        referenceId: { in: bookingIds },
        elapsedMinutes: { gte: minElapsedMinutes },
      },
      select: { referenceId: true },
    });
    return new Set(reminders.map((reminder) => reminder.referenceId));
  }

  /**
   * Records the reminder before it is sent, so overlapping runs send it once.
   * Returns null when the booking is no longer pending or the reminder is already recorded.
   */
  async claimPendingBookingReminder({
    bookingId,
    elapsedMinutes,
  }: {
    bookingId: number;
    elapsedMinutes: number;
  }): Promise<number | null> {
    return this.prismaClient.$transaction(async (tx) => {
      // ReminderMail has no unique key, so the booking row is the lock that serialises claims.
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${bookingId} FOR UPDATE`;

      const booking = await tx.booking.findFirst({
        where: { id: bookingId, status: BookingStatus.PENDING },
        select: { id: true },
      });
      if (!booking) return null;

      const existing = await tx.reminderMail.findFirst({
        where: {
          reminderType: ReminderType.PENDING_BOOKING_CONFIRMATION,
          referenceId: bookingId,
          elapsedMinutes: { gte: elapsedMinutes },
        },
        select: { id: true },
      });
      if (existing) return null;

      const reminder = await tx.reminderMail.create({
        data: {
          referenceId: bookingId,
          reminderType: ReminderType.PENDING_BOOKING_CONFIRMATION,
          elapsedMinutes,
        },
        select: { id: true },
      });
      return reminder.id;
    });
  }

  async delete(id: number): Promise<void> {
    await this.prismaClient.reminderMail.delete({ where: { id }, select: { id: true } });
  }
}
