import type { PrismaClient } from "@calcom/prisma";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyTravelSchedules } from "./applyTravelSchedules";

type Trip = {
  id: number;
  userId: number;
  startDate: Date;
  endDate: Date | null;
  timeZone: string;
  prevTimeZone: string | null;
};

const db = vi.hoisted(() => ({ trips: [] as Trip[], userTimeZone: "UTC" }));

vi.mock("@calcom/features/travelSchedule/repositories/TravelScheduleRepository", () => ({
  TravelScheduleRepository: class {
    async findStartingBefore(date: Date) {
      return db.trips.filter((t) => t.startDate <= date).map((t) => ({ ...t }));
    }
    async findById(id: number) {
      return db.trips.find((t) => t.id === id) ?? null;
    }
    async savePrevTimeZone(id: number, prevTimeZone: string) {
      const trip = db.trips.find((t) => t.id === id && t.prevTimeZone === null);
      if (trip) trip.prevTimeZone = prevTimeZone;
      return Boolean(trip);
    }
    async delete(id: number) {
      const index = db.trips.findIndex((t) => t.id === id);
      if (index === -1) return false;
      db.trips.splice(index, 1);
      return true;
    }
    async findUserTimeZone() {
      return db.userTimeZone;
    }
    async setUserTimeZone(_userId: number, timeZone: string) {
      db.userTimeZone = timeZone;
    }
  },
}));

const prisma = {
  $transaction: (run: (tx: object) => Promise<boolean>) => run({}),
} as unknown as PrismaClient;
const DAY = 24 * 60 * 60 * 1000;
const fromNow = (days: number) => new Date(Date.now() + days * DAY);

function trip(overrides: Partial<Trip>): Trip {
  return {
    id: 1,
    userId: 1,
    startDate: fromNow(-3),
    endDate: null,
    timeZone: "Asia/Kolkata",
    prevTimeZone: null,
    ...overrides,
  };
}

describe("applyTravelSchedules", () => {
  beforeEach(() => {
    db.trips = [];
    db.userTimeZone = "UTC";
  });

  it("leaves a future trip without an end date alone", async () => {
    db.trips = [trip({ startDate: fromNow(0.75) })];

    await expect(applyTravelSchedules(prisma)).resolves.toEqual({ timeZonesChanged: 0, failed: 0 });

    expect(db.userTimeZone).toBe("UTC");
    expect(db.trips).toHaveLength(1);
  });

  it("applies a started trip without an end date, then removes it", async () => {
    db.trips = [trip({})];

    await expect(applyTravelSchedules(prisma)).resolves.toMatchObject({ timeZonesChanged: 1 });

    expect(db.userTimeZone).toBe("Asia/Kolkata");
    expect(db.trips).toHaveLength(0);
  });

  it("applies a trip that started days ago once and keeps the original time zone", async () => {
    db.trips = [trip({ endDate: fromNow(5) })];

    await applyTravelSchedules(prisma);
    await expect(applyTravelSchedules(prisma)).resolves.toMatchObject({ timeZonesChanged: 0 });

    expect(db.userTimeZone).toBe("Asia/Kolkata");
    expect(db.trips[0].prevTimeZone).toBe("UTC");
  });

  it("restores the original time zone when a trip has ended", async () => {
    db.userTimeZone = "Asia/Kolkata";
    db.trips = [trip({ endDate: fromNow(-1), prevTimeZone: "UTC" })];

    await expect(applyTravelSchedules(prisma)).resolves.toMatchObject({ timeZonesChanged: 1 });

    expect(db.userTimeZone).toBe("UTC");
    expect(db.trips).toHaveLength(0);
  });

  it("counts a trip that fails and still applies the next one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.trips = [trip({}), trip({ id: 2, userId: 2, timeZone: "Europe/Paris" })];
    let calls = 0;
    const failingFirst = {
      $transaction: (run: (tx: object) => Promise<boolean>) =>
        ++calls === 1 ? Promise.reject(new Error("database down")) : run({}),
    } as unknown as PrismaClient;

    await expect(applyTravelSchedules(failingFirst)).resolves.toEqual({ timeZonesChanged: 1, failed: 1 });

    expect(db.userTimeZone).toBe("Europe/Paris");
    expect(db.trips.map((t) => t.id)).toEqual([1]);
    vi.restoreAllMocks();
  });

  it("removes a trip that ended before it was ever applied", async () => {
    db.trips = [trip({ endDate: fromNow(-1) })];

    await expect(applyTravelSchedules(prisma)).resolves.toMatchObject({ timeZonesChanged: 0 });

    expect(db.userTimeZone).toBe("UTC");
    expect(db.trips).toHaveLength(0);
  });
});
