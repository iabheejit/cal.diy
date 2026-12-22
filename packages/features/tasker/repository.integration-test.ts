import { prisma } from "@calcom/prisma";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Task } from "./repository";
import { TaskProcessor } from "./task-processor";

const handler = vi.hoisted(() => vi.fn(async (_payload: string, _taskId?: string) => {}));
vi.mock("./tasks", () => ({ default: { sendWebhook: async () => handler }, tasksConfig: {} }));

const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const DAY = 24 * 60 * 60 * 1000;

async function createTask(
  data: { attempts?: number; succeededAt?: Date; updatedAt?: Date; scheduledAt?: Date } = {}
) {
  return prisma.task.create({
    data: {
      type: "sendWebhook",
      payload: runId,
      scheduledAt: new Date(Date.now() - 1000),
      ...data,
    },
    select: { id: true, attempts: true, scheduledAt: true },
  });
}

async function remaining() {
  const tasks = await prisma.task.findMany({ where: { payload: runId }, select: { id: true } });
  return tasks.map((task) => task.id);
}

describe("TaskRepository (Postgres)", () => {
  afterAll(async () => {
    await prisma.task.deleteMany({ where: { payload: runId } });
  });

  it("gives a task to only one of two concurrent claims", async () => {
    const task = await createTask();
    const leaseUntil = new Date(Date.now() + 60_000);

    const results = await Promise.all([Task.claim(task, leaseUntil), Task.claim(task, leaseUntil)]);

    expect(results.sort()).toEqual([false, true]);
  });

  it("leaves tasks that used all attempts out of the next batch", async () => {
    const due = await createTask({ attempts: 2 });
    const exhausted = await createTask({ attempts: 3 });

    const ids = (await Task.getNextBatch(1000)).map((task) => task.id);

    expect(ids).toContain(due.id);
    expect(ids).not.toContain(exhausted.id);
  });

  it("cleans up only old finished tasks", async () => {
    const old = new Date(Date.now() - 31 * DAY);
    const oldSucceeded = await createTask({ succeededAt: old, updatedAt: old });
    const oldExhausted = await createTask({ attempts: 3, updatedAt: old });
    const oldPending = await createTask({ updatedAt: old });
    const recentSucceeded = await createTask({ succeededAt: new Date() });

    await expect(Task.cleanup()).resolves.toBeGreaterThanOrEqual(2);

    const ids = await remaining();
    expect(ids).toEqual(expect.arrayContaining([oldPending.id, recentSucceeded.id]));
    expect(ids).not.toContain(oldSucceeded.id);
    expect(ids).not.toContain(oldExhausted.id);
  });

  it("runs each task once when two processors overlap", async () => {
    await prisma.task.deleteMany({ where: { payload: runId } });
    const created = await Promise.all(Array.from({ length: 12 }, () => createTask()));
    handler.mockClear();

    await Promise.all([new TaskProcessor().processQueue(), new TaskProcessor().processQueue()]);

    const runs = handler.mock.calls.filter(([payload]) => payload === runId).map(([, id]) => id);
    expect(runs.sort()).toEqual(created.map((task) => task.id).sort());
  });
});
