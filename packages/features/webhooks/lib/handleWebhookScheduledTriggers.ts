import dayjs from "@calcom/dayjs";
import logger from "@calcom/lib/logger";
import { runInPool } from "@calcom/lib/runInPool";
import type { PrismaClient } from "@calcom/prisma";
import { Prisma } from "@calcom/prisma/client";
import { DEFAULT_WEBHOOK_VERSION } from "./interface/IWebhookRepository";
import { createWebhookSignature, jsonParse, WEBHOOK_TIMEOUT_MS } from "./sendPayload";

const CONCURRENCY = 10;

export async function handleWebhookScheduledTriggers(prisma: PrismaClient) {
  const { count: expired } = await prisma.webhookScheduledTriggers.deleteMany({
    where: {
      startAfter: {
        lte: dayjs().subtract(1, "day").toDate(),
      },
    },
  });
  // get jobs that should be run
  const jobsToRun = await prisma.webhookScheduledTriggers.findMany({
    where: {
      startAfter: {
        lte: dayjs().toDate(),
      },
    },
    select: {
      id: true,
      jobName: true,
      payload: true,
      subscriberUrl: true,
      webhook: {
        select: {
          secret: true,
          version: true,
        },
      },
    },
  });

  const summary = { expired, sent: 0, failed: 0, skipped: 0 };

  // Deleting the row is the claim: only the run that removes it may send it.
  const claim = async (id: number) => {
    try {
      await prisma.webhookScheduledTriggers.delete({ where: { id } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return false;
      throw error;
    }
  };

  const run = async (job: (typeof jobsToRun)[number]) => {
    // Fetch the webhook configuration so that we can get the secret.
    let webhook = job.webhook;

    // only needed to support old jobs that don't have the webhook relationship yet
    if (!webhook && job.jobName) {
      const [appId, subscriberId] = job.jobName.split("_");
      try {
        webhook = await prisma.webhook.findUniqueOrThrow({
          where: { id: subscriberId, appId: appId !== "null" ? appId : null },
          select: { secret: true, version: true },
        });
      } catch {
        logger.error(`Error finding webhook for subscriberId: ${subscriberId}, appId: ${appId}`);
      }
    }

    const headers: Record<string, string> = {
      "Content-Type":
        !job.payload || jsonParse(job.payload) ? "application/json" : "application/x-www-form-urlencoded",
      "X-Cal-Webhook-Version": webhook?.version ?? DEFAULT_WEBHOOK_VERSION,
    };

    if (webhook) {
      headers["X-Cal-Signature-256"] = createWebhookSignature({ secret: webhook.secret, body: job.payload });
    }

    if (!(await claim(job.id))) {
      summary.skipped++;
      return;
    }

    const response = await fetch(job.subscriberUrl, {
      method: "POST",
      body: job.payload,
      headers,
      // Avoid following redirect
      redirect: "manual",
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });

    if (response.ok) summary.sent++;
    else summary.failed++;
  };

  await runInPool(jobsToRun, CONCURRENCY, async (job) => {
    try {
      await run(job);
    } catch (error) {
      summary.failed++;
      // Subscriber URLs often embed a token, so the job is identified by id only.
      console.error(
        `Webhook trigger ${job.id} failed: ${error instanceof Error ? error.name : "Unknown error"}`
      );
    }
  });

  return summary;
}
