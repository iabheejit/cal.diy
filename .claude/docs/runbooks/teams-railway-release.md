# Runbook: Release and roll back Teams on Railway

Railway project `cal-diy`, environment `production`, services `web` (built from the repo Dockerfile) and `Postgres`. `web` deploys from `main`.

## Before merging a Teams milestone to main
1. Open a draft PR from the milestone branch. Confirm the `Unit` workflow passes (it runs `yarn test`, which includes `packages/features/teams`).
2. Confirm the milestone's schema status. Milestone 1 has no migrations. If a milestone adds one, `scripts/start.sh` runs `prisma migrate deploy` before the app starts, and a failed migration now stops the container.
3. Merge to `main`. Railway starts a deploy automatically. Repo CI does not gate that deploy, so check the workflow result before merging.

## Smoke test after deploy
1. `GET /api/health` returns `{"status":"ok"}` (liveness only; it does not check the database).
2. Create a team and invite a test address from an admin account (`viewer.teams.create`, then `viewer.teams.inviteMember`). A missing or broken SMTP setup shows up here as an error, and the invite row is rolled back.

## SMTP for invites (required before invites work in production)
Invite emails use `EMAIL_FROM`, `EMAIL_SERVER_HOST`, `EMAIL_SERVER_PORT` and the other `EMAIL_SERVER_*` settings from `.env.example`. The committed defaults point at a local catcher (`localhost:1025`), so Railway must set real values. As of this runbook, none are set on the `web` service. Set them in Railway variables, then redeploy.

## Rollback
- Code: in Railway, redeploy the previous `web` deployment (the Deployments tab shows `canRollback`/`canRedeploy`). Milestone 1 has no migrations, so the database needs no rollback.
- Database: Postgres backups run on the configured daily, weekly and monthly schedules. Restore from the Postgres service's backups (`restore-service-backup`), then check the restored data. Backups are only useful once one exists; at the time of writing none had been taken yet.
- Partial invite state: if an invite email fails, `TeamService` removes the row it just wrote and logs `Team invite email failed`. If the removal also fails, it logs `Invite rollback failed, an orphaned invite row may remain`. Find the orphan in the `Membership` table (`accepted = false`) or `VerificationToken` (`teamId` set) and delete it.

## Known gaps
- No alerting or monitoring is configured in the repo. Use the Railway dashboard logs.
- Repo CI does not gate Railway deploys.
