import { prisma } from "@calcom/prisma";
import { BookingStatus } from "@calcom/prisma/enums";
import { afterAll, describe, expect, it } from "vitest";
import { ReminderMailRepository } from "./ReminderMailRepository";

const uid = `reminder-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

describe("ReminderMailRepository.claimPendingBookingReminder (Postgres)", () => {
  const repository = new ReminderMailRepository(prisma);
  let bookingId: number;

  afterAll(async () => {
    await prisma.reminderMail.deleteMany({ where: { referenceId: bookingId } });
    await prisma.booking.deleteMany({ where: { uid } });
  });

  it("lets only one of two concurrent runs claim a reminder", async () => {
    const booking = await prisma.booking.create({
      data: {
        uid,
        title: uid,
        status: BookingStatus.PENDING,
        startTime: new Date(Date.now() + 3_600_000),
        endTime: new Date(Date.now() + 7_200_000),
      },
      select: { id: true },
    });
    bookingId = booking.id;
    const claim = { bookingId, elapsedMinutes: 180 };

    const results = await Promise.all([
      repository.claimPendingBookingReminder(claim),
      repository.claimPendingBookingReminder(claim),
    ]);

    expect(results.filter((id) => id !== null)).toHaveLength(1);
    await expect(prisma.reminderMail.count({ where: { referenceId: bookingId } })).resolves.toBe(1);
  });
});
