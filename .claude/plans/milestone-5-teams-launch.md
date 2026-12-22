# Milestone 5: Teams launch — invite polish, hardening, E2E, integrations
**Created**: 2026-12-21 | **Revised**: 2026-12-22 | **Project**: Cal.diy fork — Teams | **Version**: v5.0.0

## Objective
Close the gaps left after M4 so Teams is dependable for real users on https://cal.reinglobal.org: invites are easy to find, the whole team journey is covered by an automated browser test, and Google/Zoom connect is verified.

## Already done (verified 2026-12-22, not in scope)
- SMTP on Railway and test email delivered.
- Placeholder permission checks: none left. v3.0.1 replaced them; `pbacProcedures.ts` uses `getTeamPermissionService()`.
- Logged-out `/teams` visitors go to `/auth/login?callbackUrl=/teams`.
- v4.0.1: team slots load via tRPC; `ErrorWithCode` returns its own status instead of 500.

## Owner decisions (2026-12-22)
- **D1 Rate limiting: not needed.** AC 2 dropped; limits stay off. Accepted risk: login, signup and booking endpoints have no request limit. `getIP` would need a trusted header before any future limiter.
- **D2 Invite privacy: keep as is.** AC 3 dropped. A team admin can tell whether an invited email has an account.
- **D3 Next.js:** update as part of this milestone (AC 13).
- **D4 Composio:** dropped for now, may be tried later. Google and Zoom use the built-in apps (AC 10).

## Acceptance Criteria
1. **Invite banner.** A signed-in user with pending team invites sees one banner in the app shell (`apps/web/modules/shell/banners`) with the invite count and a link to `/teams`. It is gone, without a reload, once the last invite is accepted or declined. `useBannersHeight` counts it only when it is shown.
   - RTL tests: zero invites renders nothing; one; many (one banner, plural text); accepting the last invite invalidates the query the banner reads.
2. **Rate limiting.** Dropped (D1).
3. **Invite privacy.** Dropped (D2).
4. **Logo upload is atomic.** The avatar upsert and the `logoUrl` update run in one database transaction inside a repository method; `TeamService.uploadLogo` makes one call. Integration test against Postgres: when the team update fails, the previous avatar row keeps its `objectKey` and `data`, and `logoUrl` is unchanged. A mocked unit test alone does not satisfy this.
5. **Logo picker.** On the team profile page the file input accepts PNG, JPEG and WebP only, and choosing an SVG (including by drag or "all files") shows a translated error, opens no cropper and sends no request. The restriction is an optional `ImageUploader` prop, so other uploaders are unchanged. RTL tests: SVG refused; PNG accepted; one successful upload calls `showToast` with success exactly once.
6. **Not-found status.** A signed-in `GET /event-types/{id}` for another user's event, and for an id that does not exist, answers HTTP 404. The cause is `event-types/[type]/loading.tsx`: Next sends 200 with the skeleton before `notFound()` runs. Remove `loading.tsx`; if a skeleton is wanted, render it from a `<Suspense>` inside `page.tsx`, after the access check. The check stays in `page.tsx`. Verified by a Playwright request asserting status 404 for the other user's event and 200 for the owner's. Accepted cost: in-app navigation to the editor no longer shows the skeleton immediately.
7. **Slots cleanup.** (a) `slots/util.ts` has no local `QualifiedHostsService` type; it imports the type from `packages/features/host/services/QualifiedHostsService`. (b) `packages/features/di/modules/QualifiedHosts.ts` binds through `bindModuleToClassOnToken` and exports a `moduleLoader`, used by both containers that load it (`QualifiedHosts.ts`, `AvailableSlots.ts`). (c) `getEventTypeId` in `slots/util.ts` resolves team slugs through `TeamPublicService`, not `teamRepo.findBySlug`; tests: mixed-case slug resolves, unknown slug gives NOT_FOUND. (d) The zero-host unit case already exists in `QualifiedHostsService.test.ts` and still passes.
8. **Reserved slugs.** `forms`, `routing`, `docs`, `pricing` and `legal` are refused when creating a team or changing its URL. Existing teams keep working: `TeamPublicService.findPublicTeamBySlug` returns null for every reserved slug, so extending the shared list would take a team already using one of these offline. The new words are therefore checked on write only. Tests: create and rename refused; a stored team with slug `docs` still resolves publicly. The production count of teams using these slugs is recorded here before release.
9. **Playwright E2E** in `apps/web/playwright/teams.e2e.ts`, project `@calcom/web`, against a local Postgres, with no `page.route` or other request mocking. Through the UI: create team → invite an existing user → that user sees the banner and accepts → create a round-robin event with both as hosts → book from `/team/{slug}/{type}` in a signed-out context. Asserts the success page and one `Booking` row whose organizer is a host.
   - **Must catch the v4.0.1 bug:** with the `useApiV2` default in `apps/web/modules/schedules/hooks/useEvent.ts` temporarily set to `true`, the test fails. Output of both runs goes in the PR.
   - **Setup:** the exact commands are in the PR and in `.claude/docs/runbooks/`. See Operational Considerations for what the local environment lacks.
10. **Google and Zoom** connect on production, and one booking creates a calendar event and a Zoom link. Evidence: the booking uid, with its two `BookingReference` types (`google_calendar`, `zoom_video`), recorded here. *Blocked on owner:* OAuth apps created, account granted ADMIN with 2FA, keys entered in Settings → Admin → Apps. Does not block release of 1–9, 11 and 12.
11. **Docs.** `.claude/docs/api/teams.md` lists every `viewer.teams.*` procedure with input, output, required role and errors. One ADR in `.claude/docs/architecture/` records the public team booking design and the D1/D2 accepted risks. `.claude/docs/changelog.md` has a v5.0.0 entry.
12. **Release.** `TZ=UTC yarn test` has no failures, `apps/web` tsc reports 0 errors, `packages/features` tsc at most 89 (M4 baseline), the PRs are merged and the Railway deployment status is SUCCESS. Production smoke, in an unmodified browser with no request interception: open a team page, load slots, book, receive the email, cancel.
13. **Next.js** is 16.4.6 in `apps/web` (from 16.4.3), with no published advisory for the installed version. Production build succeeds, unit suite and web tsc as in AC 12, and the AC 9 E2E passes on it.

## Security Considerations
- No request limits on public or auth endpoints (D1, accepted).
- Invite responses reveal whether an email has an account to team admins (D2, accepted).

## Design Considerations
- The banner reuses `TopBanner`, is keyboard reachable and is readable at 375px. All text goes through `t()`.

## Out of Scope
Organizations, sub-teams, billing, SSO, API v2 deployment, managed event types.

## Design review only (no code unless escalated)
Reschedule/`bookingUid` attendee data on the team route (same model as user route); 24h avatar cache after logo removal.

## PR split
- PR1 invites: AC 1
- PR2 Next.js: AC 13
- PR3 hardening: AC 4–8
- PR4 E2E and docs: AC 9, 11, and the status test in AC 6
- After merge: AC 10 (owner), 12

## Dependencies
M1–M4 and v4.0.1 live. PR4 follows PR1–PR3. AC 10 depends on the owner.

## Operational Considerations
- No migration and no new env vars expected.
- Local E2E environment, checked 2026-12-22: Postgres 16 is installed but stopped, and there is no `.env`. Playwright 1.57.0 expects Chromium build 1200 but only 1243 is installed, so the default launch fails; launching 1243 through `executablePath` works. `playwright.config.ts` has no such option, so either install build 1200 or add an env-driven path. The config starts a production build (`next start`), so build first or run a server on port 3000. Run with `--workers=1`. No mail server is needed: `BaseEmail.sendEmail` logs send failures and does not throw.
- Rollback: redeploy the previous Railway deployment.
