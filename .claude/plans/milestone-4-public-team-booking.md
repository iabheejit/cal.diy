# Milestone 4: Public team booking pages
**Created**: 2026-12-21 | **Target**: 2026-12-28 | **Project**: Cal.diy fork — Teams

## Objective
Anyone can open `/team/{slug}`, pick a team event, see slots computed across its hosts, and book a round-robin or collective event. The right hosts get the booking, the calendar events and the emails.

## Acceptance Criteria
1. **Team profile page.** `/team/[slug]` renders for a root team (`parentId: null`, `isOrganization: false`). It shows the name, logo, bio, and event types that are neither hidden nor managed, each linking to `/team/[slug]/[type]`. Members are listed only when the team is not `isPrivate` and `hideBookATeamMember` is false. *Verify:* `team-public-view.test.tsx` (RTL) and `TeamPublicService.test.ts`.
2. **Team event Booker page.** `/team/[slug]/[type]` renders the Booker with `isTeamEvent: true`, team branding and the host avatars that `getPublicEvent` returns, which are masked for private teams. *Verify:* `getServerSideProps` unit test for `team/[slug]/[type]`; smoke step S2.
3. **Slots by team slug.** `slots.getSchedule` with `isTeamEvent: true`, `usernameList: [teamSlug]` and `eventTypeSlug` returns slots for the team event. Today it throws NOT_FOUND. An unknown team, or an event that belongs to another team, still returns NOT_FOUND. *Verify:* `slots/util.getEventTypeId.test.ts`, plus an integration case in `packages/features/bookings/lib/handleNewBooking/test/team-slots.test.ts`.
4. **Round robin.** With 2 hosts, one busy, the booking goes to the free host through `getLuckyUser`. When both are free, the lucky-user choice is used. The organizer email and calendar event go only to the assigned host. *Verify:* `team-round-robin.test.ts` using the `createBookingScenario` helpers.
5. **Collective.** With 2 hosts both free, the booking includes both: both are on the calendar event and both get emails. With one host busy, the booking is rejected with `NoAvailableUsersFound`. *Verify:* `team-collective.test.ts`.
6. **Booking path host resolution.** `getQualifiedHostsService()` in `di/containers/QualifiedHosts.ts` returns the same real implementation the slots path uses, so slots and booking agree. The no-op is removed. *Verify:* `QualifiedHosts.test.ts`, which covers fixed/RR split, `routedTeamMemberIds` and fallback hosts. The tests for AC 4 and 5 stay green.
7. **Hidden and private handling, and 404s.** These return Next `notFound()`, not a 500:
   - an unknown slug, a sub-team or org slug, or a reserved slug
   - a hidden event type, a non-team event, or an event of another team
   - `/team/[slug]` for a team with zero visible events still renders, with an empty state

   *Verify:* `getServerSideProps` tests and smoke step S4.
8. **Dashboard links work.** The permalink and "copy link" on the event-type editor and listing (`/team/<slug>/<event>`) open the page from AC 2 on `cal.reinglobal.org`. *Verify:* smoke step S3.
9. **No-access event type editor.** `/event-types/[id]` for an event the viewer cannot read renders the app 404, not "Something went wrong" or React #441. Plain `throw new Error` calls are replaced with `notFound()`. The hard-coded `permissions: {all true}` is computed from `TeamPermissionService`. *Verify:* `event-types/[type]/page.test.tsx`; smoke step S5.
10. **Logo upload (C).** Team admins upload a logo image in team settings; it is stored via `uploadLogo` and rendered from `/api/avatar/<uuid>.png` on the public page. An external `https://` URL submitted to the API is rejected with BAD_REQUEST. *Verify:* `teams.schema.test.ts` (rejects external URLs, accepts avatar path) and an update-handler test that stores the upload; smoke S1 shows the logo.
11. **Carry items.** These carry items are done (contents per the Owner Decisions below):
    - `TeamRepository.findBySlug` is re-added.
    - The reserved-slug check applies to team create and rename.
    - The slug-uniqueness race is closed by the index or by the fallback.
    - The team avatar route works or is removed.

    *Verify:* `TeamService.test.ts` (reserved and taken slugs) and `TeamRepository.test.ts` (P2002 mapped to BadRequest).

## Approach
All code is written fresh as FOSS. Nothing is read from or copied from cal.com `ee` code. Layers are repository, then service (with DI moduleLoader), then route. Prisma `select` only, DTOs at the page boundary, no `as any`, `ErrorWithCode` outside tRPC.

- **Data.** `TeamRepository`:
  - Add `findBySlug({ slug })`. It filters on `parentId: null, isOrganization: false` and selects `id, slug, name, bio, logoUrl, isPrivate, hideBookATeamMember, theme, brandColor, darkBrandColor`.
  - Add `findPublicEventTypesByTeamId`, which filters on `hidden: false` and `schedulingType != MANAGED` and orders by `position desc, id`.
  - Move `findAssignAllEventTypesByTeamId` to `EventTypeRepository` (carry).
  - Add `EventTypeRepository.findFirstEventTypeId({ slug, teamId })`, which already supports `teamId_slug`. It is reused as is.
- **Service.**
  - New `packages/features/teams/services/TeamPublicService.ts`. It returns `TeamPublicProfileDto` (in `packages/lib/dto/`) and owns the visibility rules: private teams and `hideBookATeamMember` hide members, and reserved or unknown slugs return null.
  - DI: token, module and container under `packages/features/teams/di/`.
- **Routes** (App Router; a static `team` segment beats `[user]`):
  - `apps/web/app/(booking-page-wrapper)/team/[slug]/page.tsx` uses `server/lib/team/[slug]/getServerSideProps.ts`, which calls `TeamPublicService`.
  - `team/[slug]/[type]/page.tsx` uses `server/lib/team/[slug]/[type]/getServerSideProps.ts`, which calls `EventRepository.getPublicEvent({ username: slug, eventSlug: type, isTeamEvent: true, org: null, fromRedirectOfNonOrgLink: false }, session?.user?.id)`. It returns `notFound()` on null, then renders through the existing `users-type-public-view` Booker path with `isTeamEvent` and `teamSlug` passed through.
  - New view `apps/web/modules/teams/views/team-public-view.tsx`, modelled on `users-public-view.tsx`.
- **Slots.** In `packages/trpc/server/routers/viewer/slots/util.ts`, `getEventTypeId` gets a team branch: when `isTeamEvent`, it resolves the team via `TeamRepository.findBySlug(usernameList[0])`, then calls `findFirstEventTypeId({ slug, teamId })`. It throws NOT_FOUND only on a miss. There is no schema change in `slots/types.ts`: reusing `usernameList[0]` keeps the API non-breaking.
- **Booking.** Extract the real host-qualification function from `di/modules/QualifiedHosts.ts` and bind it in `di/containers/QualifiedHosts.ts`. `RegularBookingService` needs no change: the scouts confirmed RR, collective, `getLuckyUser`, `computeTeamData` and `EventManager` are intact.
  - Gap to close: there is no `assignAllTeamMembers` expansion when an event has no host rows. Since M3, `TeamEventHostSyncService` writes host rows, so the plan asserts that in a test instead of adding expansion logic.
- **Event-types page.** `apps/web/app/(use-page-wrapper)/event-types/[type]/page.tsx`:
  - Wrap the cached call. On `TRPCError` NOT_FOUND or FORBIDDEN, call `notFound()`.
  - Replace the two plain throws.
  - Compute permissions via `getTeamPermissionService()` for team events; the personal owner gets all permissions.
- **Avatar.** `/api/user/avatar` does not exist (checked: `apps/web/app/api/user` has only `referrals-token`). The `next.config.ts` rewrite `/team/:teamname/avatar.png` is therefore dead. See Owner Decision C.
- **Risks.**
  - Private-team masking regressions: covered by the existing M3 wiring tests plus AC 1.
  - Root-namespace collisions between `/team/*` and usernames: covered by the reserved list.
  - `getBookerBaseUrlSync` stub: correct only if `NEXT_PUBLIC_WEBAPP_URL` is the production host.

## Owner Decisions (decided 2026-12-21 — all three approved)
- **A. Partial unique index — APPROVED.** Migration `packages/prisma/migrations/<ts>_team_slug_unique_root/` with `CREATE UNIQUE INDEX "Team_slug_root_key" ON "Team"("slug") WHERE "parentId" IS NULL;`. Run the duplicate-slug check SQL against prod first (prod currently has no teams after smoke cleanup). `createWithOwner`/`update` map Prisma P2002 → `ErrorWithCode.Factory.BadRequest("slug_taken")`; the service pre-check stays for the friendly message. Rollback: `DROP INDEX "Team_slug_root_key"`.
- **B. Reserved slug list — APPROVED, teams only.** `packages/lib/reservedSlugs.ts` with: team, teams, apps, settings, api, auth, event-types, availability, bookings, booking, workflows, insights, d, org, signup, login, logout, embed, video, success, reschedule, cancel, 404, 500, admin, public, static, _next. Enforced (case-insensitive) in `TeamService` on create and slug rename, with a translated error key. Usernames are not changed in M4.
- **C. Logos — APPROVED: uploaded logos only.** The team profile settings replace the free-text "Logo URL" field with an image upload (reuse the existing upload component used for user avatars). The server accepts a base64 image, validates type/size, stores it with the existing `uploadLogo({ teamId, logo })` (`packages/lib/server/avatar.ts`, served same-origin at `/api/avatar/<uuid>.png`), and saves that path as `logoUrl`. The tRPC schema stops accepting arbitrary `https://` URLs: `logoUrl` may only be null or a `/api/avatar/<uuid>.png` path. `img-src 'self'` already covers it, so CSP is never widened. The dead `/team/:teamname/avatar.png` rewrite in `next.config.ts` is deleted. No existing external logos in prod to migrate.

## Files Affected
- **New:**
  - `apps/web/app/(booking-page-wrapper)/team/[slug]/page.tsx` and `.../team/[slug]/[type]/page.tsx`
  - `apps/web/server/lib/team/[slug]/getServerSideProps.ts` and `.../[type]/getServerSideProps.ts`
  - `apps/web/modules/teams/views/team-public-view.tsx`
  - `packages/features/teams/services/TeamPublicService.ts` and `packages/features/teams/di/TeamPublicService.{module,container}.ts`
  - `packages/lib/dto/TeamPublicProfileDto.ts`
  - `packages/lib/reservedSlugs.ts` (B)
  - migration `team_slug_unique_root` (A)
- **Modified:**
  - `packages/features/teams/repositories/TeamRepository.ts`, `packages/features/eventtypes/repositories/eventTypeRepository.ts`
  - `packages/features/teams/services/TeamService.ts`
  - `packages/trpc/server/routers/viewer/slots/util.ts`
  - `packages/features/di/containers/QualifiedHosts.ts`, `packages/features/di/modules/QualifiedHosts.ts`
  - `apps/web/app/(use-page-wrapper)/event-types/[type]/page.tsx`
  - `apps/web/next.config.ts` (delete dead avatar rewrite)
  - `apps/web/modules/teams/views/team-profile-view.tsx`, `packages/trpc/server/routers/viewer/teams/teams.schema.ts` and the team update handler (logo upload, C)
  - `packages/i18n/locales/en/common.json`
- **PR split:**
  - PR1 data and service (with A and B)
  - PR2 slots and QualifiedHosts, with the booking tests
  - PR3 web routes and view
  - PR4 event-types `notFound`

## Tests Required
- **Unit:**
  - `TeamRepository.test.ts` (findBySlug filters, P2002 mapping)
  - `TeamService.test.ts` (reserved and taken slugs)
  - `TeamPublicService.test.ts` (private, hideBookATeamMember, hidden events)
  - `slots/util.getEventTypeId.test.ts` (team hit, team miss, cross-team event)
  - `QualifiedHosts.test.ts`
  - getServerSideProps tests for both team routes (found, 404 cases)
  - `event-types/[type]/page.test.tsx` (NOT_FOUND, FORBIDDEN, computed permissions)
- **RTL:** `team-public-view.test.tsx` (empty state, member visibility, links).
- **Integration** (`createBookingScenario`):
  - `team-round-robin.test.ts`: 2 hosts with one busy, and both free
  - `team-collective.test.ts`: both free, and one busy rejected
  - `team-slots.test.ts`
- **Run:** `TZ=UTC npx vitest run <files>` from the repo root (it fails from `packages/features`), then `yarn type-check:ci --force` and Biome.
- **Smoke on `cal.reinglobal.org`** after deploy:
  - S1: the team page loads.
  - S2: the Booker shows slots.
  - S3: dashboard copy-link opens the page.
  - S4: an unknown slug and a hidden event both give 404.
  - S5: another user's `/event-types/<id>` gives 404.
  - S6: book an RR event and a collective event, and confirm the emails arrive through UnitPost.

## Out of Scope
- Org domains and the `/org/:slug` rewrites
- Embed-specific team routes
- Instant meetings
- Payments, beyond whatever already works for user events
- `assignRRMembersUsingSegment`, `rrHostSubsetIds`, RR weights, same-RR-host-on-reschedule (the FilterHosts no-op stays)
- Team URL prefix in the create dialog (M5)
- The 13 permission stubs outside event types (M5)

## Dependencies
- M3 merged: host rows, TeamPermissionService, private masking.
- Owner decisions A, B and C: approved 2026-12-21.
- `NEXT_PUBLIC_WEBAPP_URL` is set to the production host.

## Design Considerations
Divya is not in the active backend profile, so this is a self-check against `users-public-view`. Flows: browse the team page, pick an event, use the Booker, see the success page. Requirements:
- Team header with logo fallback initials; event cards with duration and a scheduling-type badge.
- An empty state with no events.
- Private teams show no member avatars.
- All strings go through `t()`.
- Keyboard-reachable cards, alt text on logos, and mobile at 375px.

## Operational Considerations
Production is `cal.reinglobal.org` on Railway, with email via UnitPost SMTP.
- No new env vars. Confirm `NEXT_PUBLIC_WEBAPP_URL=https://cal.reinglobal.org`.
- Migration (A) runs via `db-deploy` on release. Run the duplicate-slug query against prod Postgres first, and roll back by `DROP INDEX`.
- The public routes are unauthenticated and DB-backed. Watch Railway CPU and DB connections after launch. Rate limiting is deferred.
- Watch logs for NOT_FOUND spikes from `slots.getSchedule`.
- Confirm UnitPost delivers RR and collective emails (smoke S6).

## Fundability / Demo Value
This is the first time a team can share one link and have clients book whoever is free, or the whole group. It is the core promise of Teams and the demo for REIN and partners: "book our team" in one URL, self-hosted and fully FOSS.