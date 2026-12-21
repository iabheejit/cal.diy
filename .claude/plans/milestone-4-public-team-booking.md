# Milestone 4: Public team booking pages
**Created**: 2026-12-21 | **Target**: 2026-12-28 | **Project**: Cal.diy fork — Teams
**Reviewed**: Vikram, 2026-12-21 (REFINE applied; see audit trail "Plan Review — Milestone 4")

## Objective
Anyone can open `/team/{slug}`, pick a team event, see slots computed across its hosts, and book a round-robin or collective event. The right hosts get the booking, the calendar events and the emails.

## Acceptance Criteria
Every criterion has a code-and-test verification. Smoke steps on `cal.reinglobal.org` are post-deploy evidence only (see Operational Considerations) and never the sole check for a criterion.

1. **Team profile page.** `/team/[slug]` renders for a root team (`parentId: null`, `isOrganization: false`). It shows the team name, logo, bio, and each event type with `hidden: false` and `schedulingType != MANAGED`, linking to `/team/[slug]/[type]`. The member section is rendered only when `isPrivate` is false and `hideBookATeamMember` is false. When hidden, the section is absent from the DOM, not only visually hidden.
   *Verify:* `TeamPublicService.test.ts` (visibility matrix: `isPrivate` × `hideBookATeamMember` × member count, returns the expected DTO). `team-public-view.test.tsx` (RTL: member section absent from DOM when hidden; each event card's href is `/team/<slug>/<type>`).

2. **Team event Booker page.** `/team/[slug]/[type]` calls `EventRepository.getPublicEvent` with `isTeamEvent: true`, and renders the Booker with `isTeamEvent: true`, `teamSlug`, and branding from the team row (`theme`, `brandColor`, `darkBrandColor`). Host avatars come from `getPublicEvent`. For a private team, a viewer who is anonymous or a pending member gets an empty host list.
   *Verify:* `team/[slug]/[type]/getServerSideProps` unit test asserts the props for (a) public team: hosts present, branding passed; (b) private team, anonymous viewer: hosts empty, `isTeamEvent: true`; (c) private team, accepted member: hosts present. The Booker rendering itself is covered by the existing Booker tests and is not re-tested here.

3. **Slots by team slug.** `slots.getSchedule` with `isTeamEvent: true`, `usernameList: [teamSlug]` and `eventTypeSlug` returns slots for the team event. Resolution: `TeamRepository.findBySlug(usernameList[0])`, then `EventTypeRepository.findFirstEventTypeId({ slug, teamId })`. These return NOT_FOUND: an unknown team slug; an event slug that does not exist in that team; a `usernameList[0]` that is a personal username with `isTeamEvent: true` (no team row). Requests with `isTeamEvent: false` are unchanged.
   *Verify:* `slots/util.getEventTypeId.test.ts` (team hit, unknown team, event in another team, personal username with `isTeamEvent: true`, personal path unchanged). `packages/features/bookings/lib/handleNewBooking/test/team-slots.test.ts` (integration: a team event with two free hosts returns non-empty slots).

4. **Round robin.** Team RR event, 2 hosts.
   - (a) Host A busy for the requested slot: the booking's organizer is host B.
   - (b) Both free: the booking's organizer equals the host returned by `getLuckyUser` for that call (assert against the spy's return value).
   - In both cases the calendar event's host/attendee list contains only the assigned host, and the organizer-notification email is sent only to the assigned host (assert the recipient set).
   *Verify:* `team-round-robin.test.ts` using `createBookingScenario` (`packages/testing/src/lib/bookingScenario/bookingScenario.ts`). Assertions on `booking.userId`, the calendar-event payload, and the email-send spy.

5. **Collective.** Team collective event, 2 hosts.
   - (a) Both free: the calendar event lists both hosts, and the organizer-notification email recipient set equals both hosts.
   - (b) One host busy: the booking is rejected with error code `NoAvailableUsersFound` (assert the code, not the message).
   *Verify:* `team-collective.test.ts`.

6. **Booking path host resolution.** `getQualifiedHostsService()` in `packages/features/di/containers/QualifiedHosts.ts` binds the real implementation from `packages/features/di/modules/QualifiedHosts.ts`. Slots and booking resolve hosts through this one token. The no-op binding is deleted; `rg` for it in `packages/features/di` returns zero matches. An assign-all team event with zero host rows fails closed with `NoAvailableUsersFound` (no implicit expansion of members). *Decision by Vikram; the owner may override before PR2.*
   *Verify:* `QualifiedHosts.test.ts` covers fixed/RR split, `routedTeamMemberIds`, fallback hosts, and the zero-host-rows case. The AC 4 and AC 5 test files stay green.

7. **Hidden, private and 404 handling.** These return the Next `notFound()` result, not a 500:
   - `/team/[slug]`: an unknown slug, a sub-team slug (`parentId` set), an org slug (`isOrganization: true`), or a reserved slug (B).
   - `/team/[slug]/[type]`: all of the above, plus a hidden event type, a managed event type, a personal event (`userId` set, no `teamId`), and an event that belongs to a different team than the slug.
   - `/team/[slug]` for a root team with zero visible events renders with an empty state, not a 404.
   *Verify:* `TeamPublicService.test.ts` (unknown, sub-team, org, reserved → null). getServerSideProps tests for both routes assert `notFound` for each listed case and page props for the empty-state case.

8. **Event permalink and copy link.** The permalink and copy-link on the event-type editor and listing produce `${NEXT_PUBLIC_WEBAPP_URL}/team/<teamSlug>/<eventSlug>` for team events. *Verify:* unit test on the permalink builder. Note: the coder must first locate the builder (the scout reports that would name it were not present in the scratchpad), and confirm it uses `NEXT_PUBLIC_WEBAPP_URL` and not a stub (see Risks).

9. **No-access event type editor.** `/event-types/[id]` for an event the viewer cannot read (not the personal owner; not an accepted member of the owning team) renders the app 404 via `notFound()`. The two plain `throw new Error` calls are replaced. The hard-coded `permissions: {all true}` is computed from `TeamPermissionService`: the personal owner gets all true; a team MEMBER gets exactly the flags `TeamPermissionService` returns for MEMBER, and never `all: true`.
   *Verify:* `event-types/[type]/page.test.tsx`: (a) cached call throws `TRPCError` NOT_FOUND → `notFound` called; (b) FORBIDDEN → `notFound` called; (c) team MEMBER viewer: `permissions` flags match `TeamPermissionService` MEMBER output; (d) personal owner: all true.

10. **Logo upload (C).** Team admins (ADMIN or OWNER, checked through `TeamPermissionService`) upload a logo in team profile settings. Rules, all server-side:
    - Accepted types: PNG, JPEG, WebP, detected by magic bytes, not only the declared MIME. SVG is rejected.
    - Maximum size: 512 KB decoded. *Vikram-proposed defaults; the owner may change them before PR5.*
    - The image is stored via `uploadLogo({ teamId, logo })` (`packages/lib/server/avatar.ts`), and `logoUrl` is saved as `/api/avatar/<uuid>.png`.
    - `teams.schema.ts` accepts `logoUrl` only as null or matching `^/api/avatar/[0-9a-f-]{36}\.png$`. Any `http(s)://` value, `javascript:` value, or other path returns BAD_REQUEST.
    - A MEMBER calling the upload returns FORBIDDEN.
    - The public page renders the logo with `alt="<team name> logo"`.
    - The dead `/team/:teamname/avatar.png` rewrite is deleted from `apps/web/next.config.ts` (lines 342-344). No `/api/user/avatar` route is added.
    *Verify:* `teams.schema.test.ts` (external https rejected; `/api/avatar/<uuid>.png` accepted; `javascript:` and other paths rejected). Team update-handler test with mocked `uploadLogo`: stores the file and saves the path; wrong magic bytes, oversize, and SVG return BAD_REQUEST; MEMBER returns FORBIDDEN. `team-profile-view` RTL: the file input is present and the free-text "Logo URL" field is gone.

11. **Carry items from M3.** All four are done:
    - `TeamRepository.findBySlug` exists (it is new; it is not re-added from an earlier version).
    - The reserved-slug check (B) runs on team create and on slug rename, case-insensitively, and returns BAD_REQUEST with the translated key `team_slug_reserved`.
    - Root-team slug uniqueness is enforced by the partial unique index `Team_slug_root_key` (A). A Prisma P2002 on that index maps to BAD_REQUEST `slug_taken`. The service pre-check stays for the friendly message. There is no fallback path.
    - `findAssignAllEventTypesByTeamId` moves from `packages/features/host/repositories/HostRepository.ts` (line 8) to `EventTypeRepository`, with its callers updated.
    *Verify:* `TeamService.test.ts` (reserved create and rename rejected case-insensitively; taken slug → `slug_taken`). `TeamRepository.test.ts` (`findBySlug` filters `parentId: null, isOrganization: false`; P2002 → BAD_REQUEST). `HostRepository`/`EventTypeRepository` test that the moved method's callers still pass.

## Approach
All code is written fresh as FOSS. Nothing is read from or copied from cal.com `ee` code. Layers are repository, then service (with DI moduleLoader), then route. Prisma `select` only, DTOs at the page boundary, no `as any`, `ErrorWithCode` outside tRPC.

- **Data.** `TeamRepository`:
  - Add `findBySlug({ slug })`. It filters on `parentId: null, isOrganization: false` and selects `id, slug, name, bio, logoUrl, isPrivate, hideBookATeamMember, theme, brandColor, darkBrandColor`.
  - Add `findPublicEventTypesByTeamId`, which filters on `hidden: false` and `schedulingType != MANAGED` and orders by `position desc, id`.
  - Move `findAssignAllEventTypesByTeamId` from `HostRepository` to `EventTypeRepository` (carry, AC 11).
  - Reuse `EventTypeRepository.findFirstEventTypeId({ slug, teamId, userId })` (exists at `eventTypeRepository.ts:1101`) as is.
- **Index (A).** The existing `@@unique([slug, parentId])` does not stop two root teams with the same slug, because Postgres treats NULL `parentId` values as distinct. That is why the partial index is needed. The index lives in the migration only. `schema.prisma` is not changed.
- **Service.**
  - New `packages/features/teams/services/TeamPublicService.ts`. It returns `TeamPublicProfileDto` (in `packages/lib/dto/`) and owns the visibility rules: private teams and `hideBookATeamMember` hide members; reserved, unknown, sub-team and org slugs return null.
  - DI: token, module and container under `packages/features/teams/di/`.
- **Routes** (App Router; the static `team` segment takes precedence over `[user]`):
  - `apps/web/app/(booking-page-wrapper)/team/[slug]/page.tsx` uses `apps/web/server/lib/team/[slug]/getServerSideProps.ts`, which calls `TeamPublicService`.
  - `team/[slug]/[type]/page.tsx` uses `apps/web/server/lib/team/[slug]/[type]/getServerSideProps.ts`, which calls `EventRepository.getPublicEvent({ username: slug, eventSlug: type, isTeamEvent: true, org: null, fromRedirectOfNonOrgLink: false }, session?.user?.id)`. It returns `notFound()` on null, then renders through the existing `users-type-public-view` Booker path with `isTeamEvent` and `teamSlug` passed through.
  - New view `apps/web/modules/teams/views/team-public-view.tsx`, modelled on `users-public-view.tsx`.
- **Slots.** In `packages/trpc/server/routers/viewer/slots/util.ts`, `getEventTypeId` (line 355, already takes `isTeamEvent`) gets a team branch. It resolves the team through `TeamRepository.findBySlug(usernameList[0])`, then calls `findFirstEventTypeId`. No schema change in `slots/types.ts`: reusing `usernameList[0]` keeps the API non-breaking.
- **Booking.** Extract the real host-qualification implementation from `di/modules/QualifiedHosts.ts` and bind it in `di/containers/QualifiedHosts.ts`. `RegularBookingService` should not need changes. This is to be confirmed by the AC 4, 5 and 6 tests, not assumed: the scout reports that claimed RR, collective, `getLuckyUser`, `computeTeamData` and `EventManager` are intact were not found in the scratchpad.
  - Zero-host-rows behaviour is fail-closed (AC 6).
- **Event-types page.** `apps/web/app/(use-page-wrapper)/event-types/[type]/page.tsx`:
  - Wrap the cached call. On `TRPCError` NOT_FOUND or FORBIDDEN, call `notFound()`.
  - Replace the two plain throws.
  - Compute permissions via `getTeamPermissionService()` for team events; the personal owner gets all permissions.
- **Avatar.** `/api/user/avatar` does not exist (`apps/web/app/api/user` has only `referrals-token`). The `next.config.ts` rewrite `/team/:teamname/avatar.png` is therefore dead. Owner Decision C removes it. The `/api/avatar/:path*` rewrite and `apps/web/app/api/avatar/[uuid]` do exist, and the CSP `img-src 'self'` covers the logo path (`apps/web/lib/csp.ts:33`).
- **Risks.**
  - Private-team masking regressions: covered by the existing M3 wiring tests and AC 1 and AC 2.
  - Root-namespace collisions between `/team/*` and usernames: covered for team slugs by the reserved list. The username `team` is not covered by B (see Gate G2).
  - `getBookerBaseUrlSync` (`packages/lib`) is correct only if `NEXT_PUBLIC_WEBAPP_URL` is the production host. Gate G3 checks this.
  - Slug index exact-match vs case: see Gate G1.

## Owner Decisions (decided 2026-12-21 — all three approved)
- **A. Partial unique index — APPROVED.** Migration `packages/prisma/migrations/<ts>_team_slug_unique_root/` with `CREATE UNIQUE INDEX "Team_slug_root_key" ON "Team"("slug") WHERE "parentId" IS NULL;`. Gate G1 runs the duplicate-slug check first. `createWithOwner`/`update` map Prisma P2002 → `ErrorWithCode.Factory.BadRequest("slug_taken")`; the service pre-check stays for the friendly message. Rollback: `DROP INDEX "Team_slug_root_key"`.
- **B. Reserved slug list — APPROVED, teams only.** `packages/lib/reservedSlugs.ts` with: team, teams, apps, settings, api, auth, event-types, availability, bookings, booking, workflows, insights, d, org, signup, login, logout, embed, video, success, reschedule, cancel, 404, 500, admin, public, static, _next. Enforced case-insensitively in `TeamService` on create and slug rename, with a translated error key. Usernames are not changed in M4. Consequence noted by review: an existing user whose username is exactly `team` will have `/team/<event>` URLs shadowed by the new route (Gate G2).
- **C. Logos — APPROVED: uploaded logos only.** The team profile settings replace the free-text "Logo URL" field with an image upload (reuse the component used for user avatar upload; name it in the PR). The server accepts a base64 image, validates it per AC 10, stores it with the existing `uploadLogo({ teamId, logo })` (`packages/lib/server/avatar.ts`, served same-origin at `/api/avatar/<uuid>.png`), and saves that path as `logoUrl`. The tRPC schema stops accepting arbitrary `https://` URLs. The dead `/team/:teamname/avatar.png` rewrite in `next.config.ts` is deleted. No external logos exist in prod to migrate (owner statement; re-checked by Gate G2's query pattern).

## Gates (run before merge of the named PR; not coding blockers)
- **G1 (before PR1 merge, before the migration runs).**
  - Duplicate root-team slugs must return zero rows:
    ```sql
    SELECT slug, count(*) FROM "Team"
    WHERE "parentId" IS NULL AND slug IS NOT NULL
    GROUP BY slug HAVING count(*) > 1;
    ```
  - Confirm `TeamService` writes slugs through `slugify` (`TeamService.ts:277`) and that the output is lowercase. If it is, the exact-match index in A is equivalent to a case-insensitive one. If it is not, stop and raise it with the owner, because it changes approved decision A.
  - Confirm `prisma migrate diff` reports no drift other than the migration's own index.
- **G2 (before PR3 deploy).** Usernames that would be shadowed by the new `/team/` route:
  ```sql
  SELECT id, username FROM "User" WHERE lower(username) = 'team';
  ```
  Zero rows is expected. If rows return, stop and raise it with the owner; B does not cover usernames.
- **G3 (before PR3 deploy).** Railway `NEXT_PUBLIC_WEBAPP_URL` equals `https://cal.reinglobal.org`.

## Files Affected
- **New:**
  - `apps/web/app/(booking-page-wrapper)/team/[slug]/page.tsx` and `.../team/[slug]/[type]/page.tsx`
  - `apps/web/server/lib/team/[slug]/getServerSideProps.ts` and `.../[type]/getServerSideProps.ts`
  - `apps/web/modules/teams/views/team-public-view.tsx`
  - `packages/features/teams/services/TeamPublicService.ts` and `packages/features/teams/di/TeamPublicService.{module,container}.ts`
  - `packages/lib/dto/TeamPublicProfileDto.ts`
  - `packages/lib/reservedSlugs.ts` (B)
  - migration `<ts>_team_slug_unique_root` (A)
- **Modified:**
  - `packages/features/teams/repositories/TeamRepository.ts`, `packages/features/eventtypes/repositories/eventTypeRepository.ts`, `packages/features/host/repositories/HostRepository.ts` (moved method, carry)
  - `packages/features/teams/services/TeamService.ts`
  - `packages/trpc/server/routers/viewer/slots/util.ts`
  - `packages/features/di/containers/QualifiedHosts.ts`, `packages/features/di/modules/QualifiedHosts.ts`
  - `apps/web/app/(use-page-wrapper)/event-types/[type]/page.tsx`
  - `apps/web/next.config.ts` (delete dead avatar rewrite, lines 342-344)
  - `apps/web/modules/teams/views/team-profile-view.tsx`, `packages/trpc/server/routers/viewer/teams/teams.schema.ts`, and the team update handler (logo upload, C)
  - `packages/i18n/locales/en/common.json` (`team_slug_reserved`, `slug_taken`, logo error keys, team page strings)
- **PR split** (order matters; PR1 → PR2 → PR3 is a hard chain, PR4 and PR5 are independent of each other):
  - PR1 data and service (A, B, carry items in AC 11). Gate G1 before merge.
  - PR2 slots and QualifiedHosts, with the booking tests (AC 3, 4, 5, 6).
  - PR3 public web routes and view (AC 1, 2, 7, 8). Gates G2 and G3 before deploy.
  - PR4 event-types `notFound` and computed permissions (AC 9).
  - PR5 logo upload and dead rewrite removal (AC 10). This PR was missing from the earlier split.

## Sizing
The plan covers three chunks: the public read path (AC 1, 2, 3, 7, 8), booking correctness (AC 4, 5, 6), and hardening (AC 9, 10, 11, including the slug migration and a new upload feature). Vikram's recommendation is a split into M4a (AC 1–8) and M4b (AC 9–11). This is an owner decision. If the owner keeps one milestone, the PR order above stands.

## Tests Required
- **Unit:**
  - `TeamRepository.test.ts` (`findBySlug` filters, P2002 mapping)
  - `TeamService.test.ts` (reserved and taken slugs, case-insensitive)
  - `TeamPublicService.test.ts` (visibility matrix, reserved, sub-team, org, hidden events)
  - `slots/util.getEventTypeId.test.ts` (team hit, unknown team, cross-team event, personal username with `isTeamEvent`)
  - `QualifiedHosts.test.ts` (including zero host rows)
  - getServerSideProps tests for both team routes (found, empty state, each notFound case)
  - `event-types/[type]/page.test.tsx` (NOT_FOUND, FORBIDDEN, computed permissions for owner and MEMBER)
  - `teams.schema.test.ts` (logo URL rules)
  - Team update handler test (logo store, magic-byte and size rejection, MEMBER FORBIDDEN)
  - Permalink builder test (AC 8)
- **RTL:** `team-public-view.test.tsx` (empty state, member visibility, event links, logo alt text); `team-profile-view` (no free-text logo field, file input present).
- **Integration** (`createBookingScenario`):
  - `team-round-robin.test.ts`: 2 hosts with one busy, and both free
  - `team-collective.test.ts`: both free, and one busy rejected
  - `team-slots.test.ts`
- **Run:** `TZ=UTC npx vitest run <files>` from the repo root (it fails from `packages/features`), then `yarn type-check:ci --force` and `yarn biome check --write .` on changed files.
- **Manual checks (not merge gates):** 375px layout for the team page; keyboard focus order across event cards.

## Post-deploy verification on `cal.reinglobal.org` (evidence for the audit trail, not merge gates)
- S1: the team page loads and the uploaded logo shows (AC 10).
- S2: the Booker shows slots for a team event (AC 2, 3).
- S3: the dashboard copy-link opens the public page (AC 8).
- S4: an unknown slug and a hidden event both return 404 (AC 7).
- S5: another user's `/event-types/<id>` returns 404 (AC 9).
- S6: book an RR event and a collective event, and confirm the emails arrive through UnitPost (AC 4, 5).

## Out of Scope
- Org domains and the `/org/:slug` rewrites, including host sync for the parent org when orgs return (M3 carry, deferred)
- Embed-specific team routes
- Instant meetings
- Payments beyond what already works for user events
- `assignRRMembersUsingSegment`, `rrHostSubsetIds`, RR weights, same-RR-host-on-reschedule (the FilterHosts no-op stays)
- Team URL prefix in the create dialog (M5)
- The 13 permission stubs outside event types (M5). Highest risk among them: `procedures/pbacProcedures.ts`, behind `bookings.getWrongAssignmentReports`, which lets every user through (M3 consolidated). Owner should track this in M5, not in M4.
- Username reserved-list enforcement (B covers teams only)
- Migration of external logo URLs (none in prod)
- Rate limiting on the public routes (see Security Considerations)
- Any change to `slots/types.ts` or to the `slots.getSchedule` input schema

## Dependencies
- M3 commits are on `claude/kind-fermi-te1gkd`, the branch M4 starts from. Merge of M3 to `main` is a separate owner decision and is still pending; M4 does not depend on it.
- Owner decisions A, B and C: approved 2026-12-21.
- Gates G1, G2 and G3 above.
- Vikram-proposed defaults for the owner to confirm before the PR named: logo limits (AC 10, before PR5), fail-closed zero-host rule (AC 6, before PR2), MEMBER permission mapping (AC 9, before PR4).
- Release runs the migration through `db-deploy`.

## Security Considerations
- **Public, unauthenticated routes.** They read through `TeamPublicService` and `getPublicEvent`. Queries use `select` only. `credential.key` is never selected or returned.
- **Visibility.** Team name, logo and bio are public by design, and a private team's page still renders. Members and host avatars are hidden for private teams (AC 1, 2). Anonymous and pending viewers get no host list.
- **Enumeration.** An unknown slug and a private team's slug are distinguishable (404 vs page). Accepted: team pages are meant to be found by slug.
- **Logo upload.** Type is decided by magic bytes; SVG is rejected (script risk); size is capped; the file gets a server-generated UUID name and is served same-origin under the existing CSP. No external URL is fetched, so no SSRF path exists. Upload is restricted to ADMIN and OWNER (AC 10).
- **Reserved slugs** stop team pages shadowing app routes (`booking`, `embed`, `api`, and so on).
- **Error responses** use fixed messages and error codes. No stack traces or internal IDs reach the client.
- **Rate limiting is absent** on the public slot and page routes. Accepted risk for M4. Watch Railway CPU and DB connections, and `slots.getSchedule` NOT_FOUND spikes, for 48 hours after deploy. Rate limiting is an M5 or ops item.

## Operational Considerations
Production is `cal.reinglobal.org` on Railway, with email via UnitPost SMTP.
- No new env vars. Gate G3 confirms `NEXT_PUBLIC_WEBAPP_URL=https://cal.reinglobal.org`.
- Migration (A) runs via `db-deploy` on release. Gate G1 runs first. Rollback: `DROP INDEX "Team_slug_root_key"`.
- The public routes are unauthenticated and DB-backed. Watch Railway CPU and DB connections after launch.
- Watch logs for NOT_FOUND spikes from `slots.getSchedule`.
- Confirm UnitPost delivers RR and collective emails (S6).

## Fundability / Demo Value
Teams go from configurable to bookable. One team link lets clients book whoever is free, or the whole group. This is the core promise of Teams and the demo for REIN and partners: "book our team" in one URL, self-hosted and fully FOSS.
