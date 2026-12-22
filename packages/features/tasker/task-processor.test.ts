import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskProcessor } from "./task-processor";

const repository = vi.hoisted(() => ({
  getNextBatch: vi.fn(),
  claim: vi.fn(),
  expire: vi.fn(),
  retry: vi.fn(),
  succeed: vi.fn(),
}));
const handler = vi.hoisted(() => vi.fn());

vi.mock("./repository", () => ({ Task: repository }));
vi.mock("./tasks", () => ({
  default: { sendWebhook: async () => handler, createCRMEvent: async () => handler },
  tasksConfig: { sendWebhook: { maxAgeHours: 24 }, createCRMEvent: { minRetryIntervalMins: 10 } },
}));

const SECRET = "whsec_do_not_log";

function task(id: string, overrides: { type?: string; scheduledAt?: Date } = {}) {
  return {
    id,
    type: "sendWebhook",
    payload: JSON.stringify({ secretKey: SECRET }),
    attempts: 0,
    maxAttempts: 3,
    scheduledAt: new Date(Date.now() - 1000),
    ...overrides,
  };
}

const process = () => new TaskProcessor().processQueue();

describe("TaskProcessor", () => {
  const logs: unknown[][] = [];

  beforeEach(() => {
    vi.resetAllMocks();
    repository.claim.mockResolvedValue(true);
    logs.length = 0;
    for (const method of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void logs.push(args));
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("runs a claimed task and marks it succeeded", async () => {
    repository.getNextBatch.mockResolvedValue([task("a")]);

    await expect(process()).resolves.toEqual({
      processed: 1,
      succeeded: 1,
      failed: 0,
      expired: 0,
      skipped: 0,
      errors: 0,
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(repository.succeed).toHaveBeenCalledWith("a");
  });

  it("does not run a task another run has claimed", async () => {
    repository.getNextBatch.mockResolvedValue([task("a")]);
    repository.claim.mockResolvedValue(false);

    await expect(process()).resolves.toMatchObject({ processed: 0, skipped: 1 });
    expect(handler).not.toHaveBeenCalled();
    expect(repository.succeed).not.toHaveBeenCalled();
  });

  it("expires a task that is too far past its due time without running it", async () => {
    const stale = task("a", { scheduledAt: new Date(Date.now() - 48 * 3_600_000) });
    repository.getNextBatch.mockResolvedValue([stale]);

    await expect(process()).resolves.toMatchObject({ expired: 1, processed: 0 });
    expect(repository.expire).toHaveBeenCalledWith(stale, expect.stringContaining("Expired"));
    expect(handler).not.toHaveBeenCalled();
  });

  it("keeps running old tasks of a type without an age limit", async () => {
    repository.getNextBatch.mockResolvedValue([
      task("a", { type: "createCRMEvent", scheduledAt: new Date(0) }),
    ]);

    await expect(process()).resolves.toMatchObject({ succeeded: 1 });
  });

  it("counts an unknown task type as a failed attempt", async () => {
    repository.getNextBatch.mockResolvedValue([task("a", { type: "nope" })]);

    await expect(process()).resolves.toMatchObject({ failed: 1 });
    expect(repository.retry).toHaveBeenCalledWith(
      expect.objectContaining({ taskId: "a", lastError: "Task handler not found for type nope" })
    );
  });

  it("carries on after one task fails", async () => {
    repository.getNextBatch.mockResolvedValue([task("a", { type: "createCRMEvent" }), task("b")]);
    handler.mockRejectedValueOnce(new Error("boom"));

    await expect(process()).resolves.toMatchObject({ failed: 1, succeeded: 1 });
    expect(repository.retry).toHaveBeenCalledWith({
      taskId: "a",
      lastError: "boom",
      minRetryIntervalMins: 10,
    });
  });

  it("does not schedule a retry when recording success fails", async () => {
    repository.getNextBatch.mockResolvedValue([task("a"), task("b")]);
    repository.succeed.mockRejectedValueOnce(new Error("database down"));

    await expect(process()).resolves.toMatchObject({ processed: 2, succeeded: 1, errors: 1 });
    expect(repository.retry).not.toHaveBeenCalled();
  });

  it.each([
    "claim",
    "expire",
    "retry",
  ] as const)("counts a task whose %s cannot be written", async (write) => {
    repository.getNextBatch.mockResolvedValue([
      task("a", write === "expire" ? { scheduledAt: new Date(0) } : {}),
    ]);
    repository[write].mockRejectedValueOnce(new Error("database down"));
    if (write === "retry") handler.mockRejectedValueOnce(new Error("boom"));

    await expect(process()).resolves.toMatchObject({ errors: 1 });
  });

  it("stops claiming tasks after 40 seconds", async () => {
    vi.useFakeTimers();
    repository.getNextBatch.mockResolvedValue(Array.from({ length: 25 }, (_, i) => task(`${i}`)));
    handler.mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 25_000)));

    const run = process();
    await vi.advanceTimersByTimeAsync(60_000);

    await expect(run).resolves.toMatchObject({ processed: 20 });
    expect(repository.claim).toHaveBeenCalledTimes(20);
  });

  it("keeps payloads out of the logs", async () => {
    repository.getNextBatch.mockResolvedValue([task("a"), task("b")]);
    handler.mockRejectedValueOnce(new Error("boom"));

    await process();

    expect(logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(logs)).not.toContain(SECRET);
  });
});
