import { prisma } from "@calcom/prisma";
import { afterAll, describe, expect, it } from "vitest";
import { applyTravelSchedules } from "./applyTravelSchedules";

const runId = `travel-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const DAY = 24 * 60 * 60 * 1000;

describe("applyTravelSchedules (Postgres)", () => {
  let userId: number;

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("keeps the original time zone when two runs overlap", async () => {
    const user = await prisma.user.create({
      data: {
        email: `${runId}@example.com`,
        username: runId,
        timeZone: "UTC",
        schedules: { create: { name: runId, timeZone: "UTC" } },
        travelSchedules: {
          create: {
            timeZone: "Asia/Kolkata",
            startDate: new Date(Date.now() - 3 * DAY),
            endDate: new Date(Date.now() + 3 * DAY),
          },
        },
      },
      select: { id: true },
    });
    userId = user.id;

    await Promise.all([applyTravelSchedules(prisma), applyTravelSchedules(prisma)]);

    await expect(
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          timeZone: true,
          defaultScheduleId: true,
          schedules: { select: { timeZone: true } },
          travelSchedules: { select: { prevTimeZone: true } },
        },
      })
    ).resolves.toEqual({
      timeZone: "Asia/Kolkata",
      defaultScheduleId: expect.any(Number),
      schedules: [{ timeZone: "Asia/Kolkata" }],
      travelSchedules: [{ prevTimeZone: "UTC" }],
    });
  });
});
