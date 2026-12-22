# Runbook: Release and roll back Teams launch (Milestone 5)

Production is `cal.reinglobal.org` on Railway (project `cal-diy`, environment `production`, services `web` and `Postgres`). `web` builds the repo Dockerfile from `main`. Plan: `.claude/plans/milestone-5-teams-launch.md`.

## What changes in production
- **Rate limits are enforced for the first time**, in memory, per process (ADR-001 in `.claude/docs/architecture/decisions.md`). This is the riskiest change: a wrong client address either switches limits off or makes strangers share one. There is no switch to turn it off; the way back is Rollback below.
- **Next.js 16.4.3 to 16.4.6.** Rolling back also brings back the 16.4.3 advisories, so roll forward soon after.
- **No migration and no new environment variables.**

## Before merging to main
1. GitHub Actions has never run on this fork, so a PR without red checks proves nothing. Paste the local results of type check, unit tests, both E2E specs and `next build` in the PR.
2. On the Railway `web` service check that:
   - `NEXT_PUBLIC_IS_E2E` is **not** set (it turns off the limiter and captcha);
   - `web` runs **one** replica (each replica counts separately);
   - `NEXT_PUBLIC_LOGGER_LEVEL` is unset or 4 or lower, otherwise the warnings below are hidden.
3. Record the number of teams on newly reserved slugs in the plan (AC 8). They keep working, whatever the count:
   ```sql
   SELECT id, slug FROM "Team" WHERE "parentId" IS NULL AND slug IN ('forms','routing','docs','pricing','legal');
   ```
4. Note the current deployment in the Railway Deployments tab. It is the rollback target.
5. Take a Postgres backup from the `Postgres` service and confirm that it is listed.
6. Merge to `main`. Railway deploys automatically.

## Client address check (do this first after the deploy)
Railway documents `X-Real-IP` as the client address. This proves it cannot be forged. It uses the signup limit (10 per minute), so bookings are not affected, and the empty body creates no account.

```bash
for i in $(seq 1 12); do
  curl -s -o /dev/null -w '%{http_code}\n' -X POST https://cal.reinglobal.org/api/auth/signup \
    -H 'content-type: application/json' -H "x-real-ip: 203.0.113.$i" -d '{}'
done
```

Within the same minute, send one such request from a second network, for example a phone hotspot. To show that two networks do not share a limit without a forged header: send 12 requests from network A, without the `x-real-ip` header, until it gets 429, then within the same minute send one from network B, which must not get 429. One request from each network proves nothing, because the limit is 10 a minute.

Read the 503 row first. If every answer was 503, the other rows do not apply.

| First network | Second network | Meaning | Action |
|---|---|---|---|
| only 503 | any | Signup is disabled at the proxy, so the request never reached the limiter. The check is invalid | Not a reason to roll back. Repeat it against another limited endpoint, or after signup is enabled |
| 429 on requests 11 and 12 | not 429 | Forged value overwritten, clients told apart | Record in the plan, continue |
| 429 on requests 11 and 12 | 429 | Everyone shares one address: 10 bookings a minute for the whole site | **Roll back** |
| never 429, and not only 503 | any | Forged value accepted, or header missing (look for `Rate limiting by IP skipped`) | **Roll back** |

The first ten answers are some other error status; only 429 matters. If the loop took more than a minute, repeat it.

## Smoke test
1. `GET /api/health` returns `{"status":"ok"}`.
2. In an ordinary browser: open a team page, load slots, book, receive the email, cancel.
3. Invite an existing user to a team. They see the banner on any app page, and it goes away once they accept or decline.
4. `/event-types/<id>` of another user answers 404.

## Logs to search in Railway `web`
| Line | Meaning |
|---|---|
| `UNKEY_ROOT_KEY is not set: rate limits are enforced in memory` | Expected after each start, once the first limited request arrives. The built-in limiter is on. |
| `Rate limiting by IP skipped: ...` | `x-real-ip` was missing or malformed. At most one line a minute per server bundle, so one line can stand for many requests. Bookings, slots, signup, password reset and signed-out cancel are then **not** limited; login, email codes and forgot password fall back to the email. |
| `Rate limit exceeded` | Someone got a 429. `limitName` says which limit, `rejectedSinceLastLog` how many since the last line (one line per limit per minute). |

`Rate limit exceeded` for `createBooking` with steady traffic means real visitors are blocked: either a shared office (accepted, 10 a minute) or the client address check above has stopped holding. Repeat that check.

## "I can't sign in or book"
Every limit in use clears by itself within a minute, except forced slow mode for banned addresses (30 seconds). Restarting `web` clears all counts at once.

## Rollback
1. Railway, `web`, Deployments, three dots on the deployment noted above, **Rollback**. It restores the old image and variables without a build. No database step: M5 has no migration.
2. The option disappears once the image passes the plan's retention period after the deployment is removed (Hobby 72 hours, Pro 120 hours). After that, revert the merge commit on `main` and let Railway build it.
3. Revert the merge on `main` in either case, or the next push deploys M5 again.
