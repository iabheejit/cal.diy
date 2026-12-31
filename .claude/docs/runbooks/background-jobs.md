# Runbook: scheduled background jobs

One Railway cron service runs `apps/cron/run-jobs.mjs` every 5 minutes. The script calls the web app and exits.

| Order | Job | Call | What it does |
|---|---|---|---|
| 1 | `tasks` | `GET /api/tasks/cron` | Runs due rows of the `Task` table (webhooks, no-show marks, payment emails, CRM, translations) |
| 2 | `webhookTriggers` | `POST /api/cron/webhookTriggers` | Sends meeting started/ended webhooks. Rows over 1 day old are dropped unsent |
| 3 | `bookingReminder` | `POST /api/cron/bookingReminder` | Emails organizers about bookings still waiting for approval |
| 4 | `changeTimeZone` | `POST /api/cron/changeTimeZone` | Applies and reverts travel schedules |
| 5 | `tasksCleanup` | `GET /api/tasks/cleanup` | Permanently deletes finished tasks older than 30 days |

Not scheduled: `selected-calendars` (delegation credentials unused), `calendar-subscriptions` and its cleanup (feature flags off), `syncAppMeta` (dry run by default). The inherited GitHub cron workflows were removed, and `vercel.json` crons do not run for this deployment.

## Set up (each production step needs the owner's approval)
1. Deploy `web` with milestone 8 first. Nothing is scheduled yet.
2. Check that the live site refuses a request with a wrong `Authorization` header on `/api/tasks/cron`, `/api/tasks/cleanup`, `/api/cron/selected-calendars`, `/api/cron/calendar-subscriptions` and `/api/cron/calendar-subscriptions-cleanup`. Check, without printing it, that production's `CRON_API_KEY` is not the sample value in `.env.example`.
3. Count the backlog with the queries below. The owner decides whether the reminder emails should go out. A recurring request can give one email per occurrence, so clear smoke-test bookings first.
4. Create an **empty** Railway service, and finish its settings before connecting the repository. Railway no longer accepts `railway.json` for new services, so set them on the service itself:
   - Root directory `/apps/cron`, Dockerfile path `Dockerfile`
   - Cron schedule `*/5 * * * *` (UTC, the shortest Railway allows), restart policy `Never`
   - Watch pattern `/apps/cron/**` (counted from the top of the repository)
   - `CRON_API_KEY` as a reference to the `web` service's variable
   - `CRON_TARGET_URL` as the public https address of the app
5. Connect this repository, branch `main`, and read the first build log. It must build `apps/cron/Dockerfile`. The root Dockerfile would start a second web app that runs migrations.
6. Run it once by hand, compare the counts with step 3, then leave the schedule on. A failed run shows as `CRASHED` and a skipped one as `SKIPPED` in the service's Cron Runs tab. Railway's docs do not say that a failed run sends a notification, so check the tab.

## Backlog (read only)
```sql
SELECT type, count(*) AS due, count(*) FILTER (WHERE "scheduledAt" < now() - interval '24 hours') AS over_24h
FROM "Task" WHERE "succeededAt" IS NULL AND attempts < "maxAttempts" AND "scheduledAt" < now() GROUP BY type;

SELECT count(*) AS to_send, count(*) FILTER (WHERE "startAfter" <= now() - interval '1 day') AS to_drop
FROM "WebhookScheduledTriggers" WHERE "startAfter" <= now();

-- Upper bound on reminder emails.
SELECT count(*) AS max_reminders FROM "Booking" b
WHERE status = 'pending' AND "createdAt" <= now() - interval '3 hours' AND "endTime" >= now()
AND NOT EXISTS (SELECT 1 FROM "ReminderMail" r WHERE r."referenceId" = b.id);

SELECT count(*) FILTER (WHERE "endDate" IS NULL) AS open_ended, count(*) AS started
FROM "TravelSchedule" WHERE "startDate" <= now();
```
Columns hold UTC without a time zone. Run `SET TIME ZONE 'UTC';` first.

## Reading a run
One line per job: name, `ok` or `failed`, HTTP status or error name, duration, and the counts.

| Line | Meaning |
|---|---|
| `Not run: ...` | `CRON_API_KEY` or `CRON_TARGET_URL` is missing or not https |
| `status=401` | The key differs from the `web` service's |
| `status=500` | A reminder or travel schedule failed, a task's state could not be written (see the `web` log), or the job crashed |
| `error=UnexpectedBody` | Something answered 200 that is not the job. Check `CRON_TARGET_URL` |
| `ok ... undelivered=N` | N reminders were refused or have an unknown outcome and are not resent. The `web` log has the codes |
| `error=TimeoutError` | No answer in 50s. The server keeps working; rows are claimed, so the next run does not repeat them |
| `ok ... failed=N` | Tasks or webhooks failed. This does not turn the run red, so look at the counts now and then |

A single failed run during a web deploy is expected. A run that never happens produces no line at all: check the run history.

Failed tasks keep their reason:
```sql
SELECT id, type, attempts, "maxAttempts", "lastError", "lastFailedAttemptAt"
FROM "Task" WHERE "succeededAt" IS NULL AND "lastError" IS NOT NULL ORDER BY "updatedAt" DESC LIMIT 20;
```
A task marked `Expired` was more than 24h past its due time and was not run.

## Pausing
Remove the cron schedule from the service (or delete the service). Nothing needs to be rolled back in the database. After a pause of more than a day, old webhooks, no-show marks, analytics events and payment emails are dropped.
