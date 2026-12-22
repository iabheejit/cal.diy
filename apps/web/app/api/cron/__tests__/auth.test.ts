// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const jobs = vi.hoisted(() => {
  const result = { failed: 0 };
  return {
    reminders: vi.fn(async () => result),
    travel: vi.fn(async () => result),
    webhooks: vi.fn(async () => result),
    taskQueue: vi.fn(async () => result),
    taskCleanup: vi.fn(async () => {}),
    appSync: vi.fn(async () => ({})),
  };
});

vi.mock("@calcom/prisma", () => ({ prisma: {}, default: {} }));
vi.mock("@calcom/features/bookings/lib/sendPendingBookingReminders", () => ({
  sendPendingBookingReminders: jobs.reminders,
}));
vi.mock("@calcom/features/travelSchedule/lib/applyTravelSchedules", () => ({
  applyTravelSchedules: jobs.travel,
}));
vi.mock("@calcom/features/webhooks/lib/handleWebhookScheduledTriggers", () => ({
  handleWebhookScheduledTriggers: jobs.webhooks,
}));
vi.mock("@calcom/features/tasker/task-processor", () => ({
  TaskProcessor: class {
    processQueue = jobs.taskQueue;
  },
}));
vi.mock("@calcom/features/tasker", () => ({ default: { cleanup: jobs.taskCleanup } }));
vi.mock("@calcom/app-store/_appRegistry", () => ({ getAppWithMetadata: jobs.appSync }));

const routes = {
  "tasks/cron": () => import("../../tasks/cron/route").then((m) => m.GET),
  "tasks/cleanup": () => import("../../tasks/cleanup/route").then((m) => m.GET),
  bookingReminder: () => import("../bookingReminder/route").then((m) => m.POST),
  changeTimeZone: () => import("../changeTimeZone/route").then((m) => m.POST),
  webhookTriggers: () => import("../webhookTriggers/route").then((m) => m.POST),
  syncAppMeta: () => import("../syncAppMeta/route").then((m) => m.POST),
  "selected-calendars": () => import("../selected-calendars/route").then((m) => m.GET),
  "calendar-subscriptions": () => import("../calendar-subscriptions/route").then((m) => m.GET),
  "calendar-subscriptions-cleanup": () =>
    import("../calendar-subscriptions-cleanup/route").then((m) => m.GET),
};

async function call(name: keyof typeof routes, authorization: string) {
  const handler = await routes[name]();
  const request = new NextRequest(`https://cal.example.com/api/${name}`, { headers: { authorization } });
  return handler(request, { params: Promise.resolve({}) });
}

const names = Object.keys(routes) as (keyof typeof routes)[];

describe("cron route authentication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_API_KEY", "api-key");
    vi.stubEnv("CRON_SECRET", undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(names)("%s refuses `Bearer undefined` while CRON_SECRET is unset", async (name) => {
    const response = await call(name, "Bearer undefined");

    expect([401, 403]).toContain(response.status);
    for (const job of Object.values(jobs)) expect(job).not.toHaveBeenCalled();
  }, 60_000);

  it.each(names)("%s accepts the raw CRON_API_KEY", async (name) => {
    const response = await call(name, "api-key");

    expect([401, 403]).not.toContain(response.status);
  }, 60_000);

  it.each(names)("%s accepts the Bearer secret when it is set", async (name) => {
    vi.stubEnv("CRON_SECRET", "secret");

    const response = await call(name, "Bearer secret");

    expect([401, 403]).not.toContain(response.status);
  }, 60_000);
});
