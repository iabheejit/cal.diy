// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const jobs = vi.hoisted(() => ({ reminders: vi.fn(), travel: vi.fn(), taskQueue: vi.fn() }));

vi.mock("@calcom/prisma", () => ({ prisma: {}, default: {} }));
vi.mock("@calcom/features/bookings/lib/sendPendingBookingReminders", () => ({
  sendPendingBookingReminders: jobs.reminders,
}));
vi.mock("@calcom/features/travelSchedule/lib/applyTravelSchedules", () => ({
  applyTravelSchedules: jobs.travel,
}));
vi.mock("@calcom/features/tasker/task-processor", () => ({
  TaskProcessor: class {
    processQueue = jobs.taskQueue;
  },
}));

const routes = [
  {
    name: "bookingReminder",
    load: () => import("../bookingReminder/route").then((m) => m.POST),
    job: jobs.reminders,
    failure: { notificationsSent: 2, undelivered: 0, failed: 1 },
    success: { notificationsSent: 2, undelivered: 1, failed: 0 },
  },
  {
    name: "changeTimeZone",
    load: () => import("../changeTimeZone/route").then((m) => m.POST),
    job: jobs.travel,
    failure: { timeZonesChanged: 2, failed: 1 },
    success: { timeZonesChanged: 2, failed: 0 },
  },
  {
    name: "tasks/cron",
    load: () => import("../../tasks/cron/route").then((m) => m.GET),
    job: jobs.taskQueue,
    failure: { processed: 2, succeeded: 1, errors: 1 },
    success: { processed: 2, failed: 2, errors: 0 },
  },
];

async function call(load: (typeof routes)[number]["load"]) {
  const handler = await load();
  const request = new NextRequest("https://cal.example.com/api/job", {
    headers: { authorization: "api-key" },
  });
  return handler(request, { params: Promise.resolve({}) });
}

describe("cron route status", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CRON_API_KEY", "api-key");
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(routes)("$name answers 500 with the counts when work failed", async ({ load, job, failure }) => {
    job.mockResolvedValue(failure);

    const response = await call(load);

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject(failure);
  }, 60_000);

  it.each(routes)("$name answers 200 when its state is consistent", async ({ load, job, success }) => {
    job.mockResolvedValue(success);

    const response = await call(load);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject(success);
  }, 60_000);
});
