// Plain Node with no dependencies, so the scheduled service needs no install step.

import process from "node:process";
import { pathToFileURL } from "node:url";

export const JOBS = [
  { name: "tasks", method: "GET", path: "/api/tasks/cron" },
  { name: "webhookTriggers", method: "POST", path: "/api/cron/webhookTriggers" },
  { name: "bookingReminder", method: "POST", path: "/api/cron/bookingReminder" },
  { name: "changeTimeZone", method: "POST", path: "/api/cron/changeTimeZone" },
  { name: "tasksCleanup", method: "GET", path: "/api/tasks/cleanup" },
];

// Five jobs at this limit still finish inside the 5 minute schedule.
const JOB_TIMEOUT_MS = 50_000;

// The key is sent in a header, so plain http is only allowed where the traffic stays private.
function parseBaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol === "https:") return url;
  const isPrivate =
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.hostname.endsWith(".railway.internal");
  return url.protocol === "http:" && isPrivate ? url : null;
}

function isJsonObject(body) {
  return typeof body === "object" && body !== null && !Array.isArray(body);
}

// Only counts and flags are printed: response bodies may hold data that does not belong in logs.
function summarise(body) {
  return Object.entries(body)
    .filter(([, value]) => typeof value === "number" || typeof value === "boolean")
    .map(([key, value]) => ` ${key}=${value}`)
    .join("");
}

export async function runJobs({
  baseUrl,
  apiKey,
  fetchImpl = fetch,
  log = console.log,
  timeoutMs = JOB_TIMEOUT_MS,
}) {
  const url = parseBaseUrl(baseUrl);
  if (!url || !apiKey) {
    log("Not run: set CRON_API_KEY and an https CRON_TARGET_URL");
    return false;
  }

  let allSucceeded = true;
  for (const job of JOBS) {
    const startedAt = Date.now();
    const elapsed = () => `${Date.now() - startedAt}ms`;
    try {
      const response = await fetchImpl(new URL(job.path, url), {
        method: job.method,
        headers: { authorization: apiKey },
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        allSucceeded = false;
        log(`${job.name} failed status=${response.status} ${elapsed()}`);
        continue;
      }
      // Any page can answer 200, so only the JSON a job returns shows that the job ran.
      const body = await response.json().catch(() => null);
      if (!isJsonObject(body)) {
        allSucceeded = false;
        log(`${job.name} failed status=${response.status} error=UnexpectedBody ${elapsed()}`);
        continue;
      }
      log(`${job.name} ok status=${response.status} ${elapsed()}${summarise(body)}`);
    } catch (error) {
      allSucceeded = false;
      log(`${job.name} failed error=${error instanceof Error ? error.name : "Unknown"} ${elapsed()}`);
    }
  }
  return allSucceeded;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const succeeded = await runJobs({
    baseUrl: process.env.CRON_TARGET_URL,
    apiKey: process.env.CRON_API_KEY,
  });
  if (!succeeded) process.exitCode = 1;
}
