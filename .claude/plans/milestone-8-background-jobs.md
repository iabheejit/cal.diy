# Milestone 8: Scheduled background jobs run in production

**Status:** IN_PROGRESS (2026-12-22). Code built. The Railway service is not created; each production step needs the owner's approval.

## Objective
Webhooks, reminders, travel time zones and queued tasks happen on time, once.

## Why it matters
Meeting webhooks, approval reminders and travel schedules are offered in the app, and nothing ran them.

## Today before this milestone (read in the code 2026-12-22)
- Nothing called the cron routes (0 hits in 24h). The GitHub cron workflows lack secrets and `vercel.json` crons do nothing on Railway.
- The cron routes did not all check credentials the same way.
- No job claimed its rows, so overlapping calls sent twice.
- The task processor logged whole task rows, webhook secrets included.
- A travel schedule without an end date was deleted without being applied.
- `/api/tasks/cleanup` reported success and deleted nothing.
- Old tasks had no age limit, reminder send errors were swallowed, and an unknown task type was picked up forever.

## Decision
One Railway cron service, every 5 minutes, running a dependency-free script (`apps/cron`) that calls the web app with `CRON_API_KEY`. The jobs are made safe to repeat first.

## Acceptance Criteria
1. All 9 routes refuse requests without a configured credential. The raw key works on all 9, and Bearer works when the secret is set.
2. Two simultaneous calls to each job against Postgres send once per row and keep the original time zone.
3. A 2-day-old `sendWebhook` or payment email task is marked expired and sends nothing.
4. No webhook secret, payload or cron key appears in web or runner logs.
5. With one job forced to 500, the other four still run and the script exits 1.
6. In production: 12 consecutive scheduled runs succeed, and one real task or meeting webhook arrives within about 5 minutes of its due time.
7. Unit tests pass with `TZ=UTC`; web types 0 errors; features types no worse than the baseline of 89. No new dependency, schema change or `as any`.

## Build notes
- **Auth.** `isCronRequestAuthorized` builds the accepted values at call time and compares digests.
- **Task queue.** `claim` moves `scheduledAt` 10 minutes ahead as a lease. 100 rows per run, 10 at a time, no new claims after 40 seconds. A 24h age limit on webhook, no-show, analytics and payment email tasks.
- **Scheduled webhooks.** Deleting the row is the claim, so delivery stays at most once. 10s request timeout, also on webhooks sent during booking.
- **Reminders.** The booking row is locked while the reminder is recorded; the email goes after the commit. A send that certainly did not happen and may work later removes the record. A 5xx refusal (except a refused login) or an unknown outcome keeps it and counts as `undelivered`. Emails switched off or an undeliverable address keep it too.
- **Travel schedules.** One transaction per trip, claimed by an update or delete.

## Test Specs
| Criterion | Test |
|---|---|
| 1 | `isCronRequestAuthorized.test.ts`, `apps/web/app/api/cron/__tests__/auth.test.ts` |
| 2 | `*.integration-test.ts` for the task repository, scheduled webhooks, reminder claim and travel schedules |
| 3, 4 | `task-processor.test.ts`, `sendAwaitingPaymentEmail.test.ts`, `handleWebhookScheduledTriggers.delivery.test.ts` |
| 5 | `apps/cron/run-jobs.test.ts` |
| 6 | Runbook `.claude/docs/runbooks/background-jobs.md` |

## Known limits
- A task whose handler runs past its 10 minute lease, or whose success can't be recorded, can run again.
- If the web app dies between claiming and sending, that webhook or reminder is lost.
- A subscriber's 4xx or 5xx on a queued `sendWebhook` still counts as success, and the payment email template still swallows mail errors.
- A reminder whose outcome is unknown (timeout or dropped connection) is not resent, so it can be lost. So is one refused with a 5xx because of a sender setting. Both show as `undelivered`.
- Failed tasks and webhooks show as counts and do not turn a run red, even when every task fails. A task state that cannot be written does. A scheduler that stops entirely raises no alert.
- `?apiKey=` still works on the cron routes. The runner does not use it.

## Out of Scope
Calendar subscriptions, delegation credentials, app metadata sync, removing the inherited GitHub workflows and `vercel.json`.

## Dependencies
v5.2.0 live. No migration or new package. New service variables: `CRON_TARGET_URL`, `CRON_API_KEY`.
