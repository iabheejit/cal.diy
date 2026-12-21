# Runbook: Release and roll back public team booking (Milestone 4)

Production is `cal.reinglobal.org` on Railway (project `cal-diy`, environment `production`, services `web` and `Postgres`). Email goes through UnitPost SMTP. Plan: `.claude/plans/milestone-4-public-team-booking.md`.

M4 adds public routes `/team/[slug]` and `/team/[slug]/[type]`, team slot resolution in `slots.getSchedule`, a real `QualifiedHostsService` binding (replacing the no-op), an event-type page `notFound()` path with computed permissions, team logo upload, and one migration.

## What changes in production
- **Migration** `packages/prisma/migrations/20261221120000_team_slug_unique_root`: adds the partial unique index `Team_slug_root_key` on `"Team"("slug") WHERE "parentId" IS NULL`. Additive only. No data is rewritten.
- **Booking path**: `getQualifiedHostsService()` now returns the real service for every booking, not only team bookings. This is the largest behavioural change in M4. There is no feature flag.
- **Public routes**: unauthenticated and DB-backed. No rate limiting (accepted risk for M4).
- **Logo storage**: uploaded logos are stored in the `Avatar` table and served from `/api/avatar/<uuid>.png`. Nothing is written to the container filesystem.
- **No new environment variables.** `NEXT_PUBLIC_WEBAPP_URL` must already be `https://cal.reinglobal.org`.

## Before merging to main
1. Confirm the `Unit` workflow is green on the milestone branch. It runs the M4 suites, including `team-round-robin`, `team-collective`, `team-slots` and `QualifiedHosts`.
2. **Gate G1 (required before the migration runs).** Duplicate root-team slugs must return zero rows. If any row returns, the index cannot be created and `prisma migrate deploy` fails. `scripts/start.sh` runs `migrate deploy` before the app starts, so the new container will not come up. Resolve the duplicates first. Do not drop the index to get past this.
   ```sql
   SELECT slug, count(*) FROM "Team"
   WHERE "parentId" IS NULL AND slug IS NOT NULL
   GROUP BY slug HAVING count(*) > 1;
   ```
   Also confirm `TeamService` lowercases slugs (`slugify`, `TeamService.ts`). The exact-match index is only equivalent to a case-insensitive one if all stored slugs are lowercase.
3. Merge to `main`. Railway starts the deploy automatically. Repo CI does not gate that deploy, so check the workflow result before merging.

## Before the public routes go live (Gates G2 and G3)
- **G2**: no username may be shadowed by the new `/team/` route. Zero rows expected:
  ```sql
  SELECT id, username FROM "User" WHERE lower(username) = 'team';
  ```
  If a row returns, stop and raise it with the owner. Reserved-slug enforcement covers teams only.
- **G3**: on the Railway `web` service, `NEXT_PUBLIC_WEBAPP_URL` equals `https://cal.reinglobal.org`. Booker and metadata URLs are built from it.

## Smoke test after deploy
1. `GET /api/health` returns `{"status":"ok"}`.
2. **S1**: `/team/<slug>` loads for a team with a logo. The logo renders from `/api/avatar/...`.
3. **S2**: `/team/<slug>/<type>` shows slots for a team event.
4. **S3**: the copy-link on the event-type editor opens the public page.
5. **S4**: an unknown team slug, a sub-team slug, a hidden event and a reserved slug (`/team/booking`) each return 404, not 500.
6. **S5**: another user's `/event-types/<id>` returns 404.
7. **S6**: book one round-robin and one collective team event. Confirm the assigned host gets the organiser email through UnitPost, and that the calendar event lists only the right hosts.
8. Check that a personal (non-team) booking still works. This verifies the `QualifiedHosts` change did not affect individual event types.

## Watch for 48 hours
- Railway CPU and Postgres connection count. Each team page render runs its data query twice (page and `generateMetadata`).
- Logs for `Slots: team event requested for unknown team slug` and `Slots: team event type not found`. Spikes mean scrapers or stale links, not a booking outage.
- Logs for `NewBooking: team event has no hosts`. Any occurrence on a team event means a host-row configuration problem. The booking is rejected on purpose (fail closed).
- Any increase in booking errors on personal event types, which would point to the `QualifiedHosts` change.

## Rollback
1. **Code**: redeploy the previous Railway deployment, or revert the M4 merge commit and redeploy. The migration is additive, so the previous code runs fine against the migrated database. Do not roll back the schema to fix a code problem.
2. **Index** (only if the index itself causes a problem, for example a write failure on slug updates):
   ```sql
   DROP INDEX "Team_slug_root_key";
   ```
   After this, root-team slug uniqueness relies on the service pre-check alone.
3. Rollback does not need a data restore. No data is written in a new shape.

## Known footgun
`schema.prisma` does not declare the partial index. `prisma migrate dev` will report drift and may generate a migration that drops `Team_slug_root_key`. Do not accept that generated migration. Keep the index in the migration history only, and check any new generated migration for `DROP INDEX "Team_slug_root_key"` before committing it.
