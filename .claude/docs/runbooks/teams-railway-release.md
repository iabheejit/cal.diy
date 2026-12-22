# Runbook: Release and roll back Teams on Railway

For milestone 5 use `teams-launch-m5.md`. This file covers milestones 1 to 3.

Railway project `cal-diy`, environment `production`, services `web` (built from the repo Dockerfile) and `Postgres`. `web` deploys from `main`.

## Before merging a Teams milestone to main
1. Open a draft PR from the milestone branch. GitHub Actions has never run on this fork (checked 2026-12-22: zero workflow runs across PRs 1 to 4), so a PR with no red checks proves nothing. Until Actions is enabled, run `yarn type-check:ci --force`, `TZ=UTC yarn test` and Biome yourself and paste the results in the PR.
2. Confirm the milestone's schema status. Milestone 1 has no migrations. If a milestone adds one, `scripts/start.sh` runs `prisma migrate deploy` before the app starts, and a failed migration now stops the container.
3. Merge to `main`. Railway starts a deploy automatically. Nothing but the Docker build gates that deploy.

### Releasing M1 and M2 together (current state)
- M1 and M2 are both on `claude/kind-fermi-te1gkd`; `main` is an ancestor of it. Merging brings about 23 commits and 46 files under `apps` and `packages`, with no Prisma migration (`packages/prisma` is unchanged), so `start.sh` has nothing new to apply.
- M2 is UI only on top of the M1 API. Rolling back the M2 code does not touch data. A Railway redeploy of the previous deployment restores the old bundle, client and server together, so there is no client/server shape skew to manage.
- Known from the M1 audit: no Postgres backup had been taken yet, and no CI gate on the Railway deploy. The Docker build is the only gate, and it runs neither the unit tests nor Biome.
- The Dockerfile runs `next build`, which type-checks `apps/web`. A type error fails the image build, so a bad type change does not reach Railway, but a lint or test failure will.

## Smoke test after deploy
1. `GET /api/health` returns `{"status":"ok"}` (liveness only; it does not check the database). The Dockerfile HEALTHCHECK uses this path.
2. Create a team and invite a test address from an admin account (`viewer.teams.create`, then `viewer.teams.inviteMember`). Check that the email arrives: a mail server failure is only logged (`sendEmail` in the Railway `web` log), the UI still says "Invite sent" and the invite row stays.
3. UI walk-through, signed in as an account that is not on any team, then as a second account:
   - `/teams` loads with the "My teams" and "Pending invites" sections. The empty states render with no console errors.
   - "New team" creates a team and lands on `/settings/teams/{id}/profile`. Submitting a taken slug shows the server message inline.
   - Profile page as OWNER: the form saves and a toast appears. "Delete team" opens a dialog whose confirm button stays disabled until the exact team name is typed. Do not delete the smoke team until the rest of the checks pass.
   - Members page as ADMIN: invite a test address, expect the "Invite sent" toast, and check the Pending signups list. Cancel the pending signup.
   - Members page as MEMBER: no invite form, no role or remove controls, and the Leave action appears only on your own row.
   - Open `/settings/teams/999999/profile` (not a member). Expect a 404 page, not a 500 and not the team's data.
   - Second account: accept the invite from `/teams`, then confirm the team appears under "My teams".
4. Where a step fails, copy the browser console error and the Railway `web` log line for the same time. Mutations show the server message in a toast or inline, so the message in the UI and the log line should match.

## SMTP for invites (required before invites work in production)
Invite emails use `EMAIL_FROM`, `EMAIL_SERVER_HOST`, `EMAIL_SERVER_PORT` and the other `EMAIL_SERVER_*` settings from `.env.example`. The committed defaults point at a local catcher (`localhost:1025`), so Railway must set real values. They are set, and a test email was delivered (checked 2026-12-22, milestone 5 plan). If invites fail to send, check these variables first; after changing one, redeploy.

## Rollback
- Code: in Railway, `web` service, Deployments tab, three dots on the previous successful deployment, **Rollback**. This restores the old Docker image and its variables without a build. **Rollback** disappears once the image passes the plan's retention period after the deployment is removed (Hobby 72 hours, Pro 120 hours); after that, revert the merge commit on `main` and let Railway build it. The next push to `main` deploys `main` again, so revert the merge there too. Milestone 1 has no migrations, so the database needs no rollback.
- Database: Postgres backups run on the configured daily, weekly and monthly schedules. Restore from the Postgres service's backups (`restore-service-backup`), then check the restored data. Backups are only useful once one exists; at the time of writing none had been taken yet.
- Partial invite state: if building an invite email fails, `TeamService` removes the row it just wrote and logs `Team invite email failed`. A refusal by the mail server does not trigger this, because `BaseEmail.sendEmail` logs it and does not throw; cancel the pending signup or remove the pending member, then invite again. If the removal also fails, it logs `Invite rollback failed, an orphaned invite row may remain`. Find the orphan in the `Membership` table (`accepted = false`) or `VerificationToken` (`teamId` set) and delete it.

## Known gaps
- No alerting or monitoring is configured in the repo. Use the Railway dashboard logs.
- Repo CI does not gate Railway deploys.

## Milestone 3 notes (team event types and host assignment)
- Migrations: none. No new env vars. No feature flag or kill switch. Rollback is the Railway redeploy above. Team event types created under M3 stay in Postgres after a rollback, so on the old build check that `/event-types` still loads and that existing team event types open in the editor.
- Permissions: creating a team event type needs ADMIN or OWNER on that team (or a system admin). Members can see team event types but cannot create them. Scheduling type must be Collective or Round robin; MANAGED is rejected.
- Hosts: a new team event type has no hosts until the assignment tab is saved, and the create call does not write hosts. Do not share its booking link before hosts are assigned. Host rows are written in the same Prisma update as the event type. Host locations, child event types and empty host-group cleanup run as separate statements afterwards, so a failure there can leave partial state. Repair by saving the event type again.
- Caching: `/event-types` groups are cached per user for 60 seconds (`unstable_cache`, key includes the user id). Create, join and leave do not invalidate the cache, so a new team tab can take up to a minute to appear, and a removed member can still see that team's tab for up to a minute. Accepted for this milestone. Server-side checks still apply to every action.
- Smoke additions: as ADMIN, create a Collective team event type, confirm it appears under the team on `/event-types` within a minute, save hosts in the assignment tab, reload, and confirm the hosts match. As MEMBER, confirm there is no team option in the create dialog. A MANAGED team event shows the "can't be assigned" message.
- Logs to search in Railway `web`: `Event type create denied` (warn, user and team ids) and `Event type create failed for user` (error, with the stack). The client only receives a generic `BAD_REQUEST` for unexpected create failures, so use these lines to diagnose.

## Milestone 5 notes (invite banner, rate limiting, Next.js 16.4.6)
- Migrations: none. New env vars: none. `NEXT_PUBLIC_IS_E2E` must not be set on `web`, at build or run time: it turns the rate limiter off.
- Before release, count teams that already use a newly reserved URL and record the result in the milestone 5 plan. They keep working, so a non-zero count does not block the release:

  ```sql
  SELECT count(*) FROM "Team" WHERE "parentId" IS NULL AND lower(slug) IN ('forms', 'routing', 'docs', 'pricing', 'legal');
  ```

- Right after deploy, prove the client address cannot be forged: send more than 200 requests to one `slots/getSchedule` URL within a minute from one machine, each with a **different** made-up `x-real-ip` header. Some must answer 429. If none do, look for `Rate limiting by IP skipped` in the `web` log (the header is missing). If that line is absent, Railway passes the forged value through: roll back.
- While that machine is limited, the same URL from a second network must answer 200. If it answers 429, everyone shares one address: roll back.
- Counts live in memory: every deploy resets them, and a second replica would double each limit. Call sites and limits are in [rate-limits.md](../api/rate-limits.md).
