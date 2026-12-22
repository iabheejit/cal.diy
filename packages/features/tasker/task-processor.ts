import { runInPool } from "@calcom/lib/runInPool";
import { Task } from "./repository";
import tasksMap, { tasksConfig } from "./tasks";

const CONCURRENCY = 10;
const LEASE_MS = 10 * 60 * 1000;
// The scheduler gives up after 50s. Rows left unclaimed are picked up by the next run.
const CLAIM_WINDOW_MS = 40_000;

export type TaskQueueSummary = {
  processed: number;
  succeeded: number;
  failed: number;
  expired: number;
  skipped: number;
  /** Tasks whose state could not be written, so they may run again. */
  errors: number;
};

type QueuedTask = Awaited<ReturnType<typeof Task.getNextBatch>>[number];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

/**
 * TaskProcessor handles the processing of tasks from the queue.
 * This is separated from task creation to avoid importing all task handlers
 * when only creating tasks, which eliminates compilation overhead.
 */
export class TaskProcessor {
  async processQueue(): Promise<TaskQueueSummary> {
    const claimDeadline = Date.now() + CLAIM_WINDOW_MS;
    const tasks = await Task.getNextBatch();
    const summary: TaskQueueSummary = {
      processed: 0,
      succeeded: 0,
      failed: 0,
      expired: 0,
      skipped: 0,
      errors: 0,
    };

    await runInPool(tasks, CONCURRENCY, async (task) => {
      if (Date.now() >= claimDeadline) return;
      try {
        await this.processTask(task, summary);
      } catch (error) {
        summary.errors++;
        console.error("Could not update task", { id: task.id, type: task.type, error: errorMessage(error) });
      }
    });

    console.info("Processed task queue", summary);
    return summary;
  }

  private async processTask(task: QueuedTask, summary: TaskQueueSummary): Promise<void> {
    // The type column is free text, so an unknown value has to be handled at run time.
    const type = task.type as keyof typeof tasksMap;
    const config = tasksConfig[type];

    if (config?.maxAgeHours && Date.now() - task.scheduledAt.getTime() > config.maxAgeHours * 3_600_000) {
      await Task.expire(task, `Expired: more than ${config.maxAgeHours}h past its due time`);
      summary.expired++;
      return;
    }

    if (!(await Task.claim(task, new Date(Date.now() + LEASE_MS)))) {
      summary.skipped++;
      return;
    }
    summary.processed++;

    try {
      const taskHandlerGetter = tasksMap[type];
      if (!taskHandlerGetter) throw new Error(`Task handler not found for type ${task.type}`);
      const taskHandler = await taskHandlerGetter();
      await taskHandler(task.payload, task.id);
    } catch (error) {
      summary.failed++;
      console.warn("Task failed", {
        id: task.id,
        type: task.type,
        attempt: task.attempts + 1,
        error: errorMessage(error),
      });
      await Task.retry({
        taskId: task.id,
        lastError: errorMessage(error),
        minRetryIntervalMins: config?.minRetryIntervalMins,
      });
      return;
    }

    // Outside the handler's catch: a failed write here must not schedule a second send.
    await Task.succeed(task.id);
    summary.succeeded++;
  }
}
