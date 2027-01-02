# Session Log

## 2026-12-21 | Milestone 0–1 | Railway deploy, Fox OS install, Teams backend
**Done**:
- Deployed Cal.diy to Railway (project `cal-diy`: Postgres + `web` from `main`; https://web-production-835a96b6.up.railway.app)
- Installed Mr Fox (Fox OS v1.5.0): agents, commands, hooks, state files; profile `backend`
- Planned Teams end-to-end as M1–M5
- M1 code: TeamRepository, TeamInviteTokenRepository, MembershipRepository writes, TeamService + role rules, DI, `viewer.teams` tRPC router, unit tests
**Next**:
- Run tests/type-check/Biome for M1, then milestone-complete audits
- Start M2 (team management UI)
**Decisions**:
- Teams rebuilt fresh as FOSS; no upstream sync; PR size cap waived
- Work stays on branch `claude/kind-fermi-te1gkd` (session-assigned) instead of `milestone/1-teams-backend`
**Resume**: <!-- RESUME: M1 verification — yarn install, vitest packages/features/teams, type-check -->

## 2026-12-21 | Milestone 1–2 | M1 audits, M2 start (post-compaction)
**Done**:
- M1 committed (1bc7f65) and pushed; Rajan audit appended; Sanjay audit returned (branch audit/fix-sanjay-m1)
- M2 plan drafted; Vikram review running
**Next**:
- Collect Priya/Arjun/Kavitha audits, merge fixes, CTO Consolidated, close M1
- Implement M2 UI (teams.list split, /teams, settings team profile/members, nav)
**Update**: M1 closed (all 5 audits merged, CTO Consolidated). M2 code done: teams.list split, getMemberActions, https/hex input rules, /teams page, New team dialog, nav item, sidebar section, /settings/teams/[id]/profile and /members. 60 tests pass; apps/web tsc 0 errors (after `cd packages/trpc && yarn build`).
**Resume**: <!-- RESUME: M2 — manual check on Railway preview, then /mr-fox-milestone-complete audits -->

## 2026-12-21 | Milestone 2 | Audits recorded, fix pass running
- M2 audits merged (Arjun, Priya, Kavitha, Sanjay) at 51feec7; audit sections + independent review appended to audit-trail (ed1a26a).
- Fix-pass workflow (backend/profile/members/sidebar, Sonnet implement + Opus review) running on branches fix/m2-*.
**Resume**: <!-- RESUME: merge fix/m2-* branches, add reported i18n keys above sentinel, run tests/trpc build/web tsc, write M2 CTO Consolidated, close M2 (v2.0.0) -->

## 2026-12-21 | Milestone 2 | COMPLETED (v2.0.0)
- Audits (5) + independent Opus review → two Sonnet-implement/Opus-review fix rounds, all merged.
- Close checks: 116 tests pass (0 skipped), apps/web tsc 0 errors, Biome 0 errors.
- Owner decisions and M3–M5 carries listed in the M2 CTO Consolidated.
**Resume**: <!-- RESUME: owner decisions pending; next is /mr-fox-plan-review for M3 (team event types) -->

## 2026-12-21 | Milestone 3 | Build + audits merged, final fix round running
- M3 built (permissions, host persistence, create UI, Assignment tab); 5 audits + independent review merged; m3fix round merged; per-user cache keys fixed (6282c85).
- Final fix workflow (schedule-id bypass, wiring tests, accept-invite, client error helper) running on m3final/* branches.
**Resume**: <!-- RESUME: merge m3final/* branches, add reported i18n keys, run trpc build + web tsc + tests + Biome, write M3 CTO Consolidated, close M3 (v3.0.0) -->

## 2026-12-21 | Milestone 3 | COMPLETED (v3.0.0)
- Final fix round (m3final/update, wiring, teams, client) merged plus direct review fixes (a03062d).
- Close checks: 556 tests pass, apps/web tsc 0, features tsc 89 (baseline), Biome 0 errors.
- CTO Consolidated written; owner decisions and M4/M5 carries listed there.
**Resume**: <!-- RESUME: owner decisions pending; next is /mr-fox-plan for M4 (public team booking pages) -->

## 2026-12-21 | Hotfix v3.0.1 | Permission stubs replaced, merged (PR #2)
- Always-allow PermissionCheckService stubs replaced with TeamPermissionService (bookings, webhooks, pbac, misc); webhook DI regression fixed (340ee04).
- Checks: 1484 tests pass, apps/web tsc 0, features tsc 89 (baseline), Biome clean on changed files (UserRepository import order is pre-existing).
- Domains: Railway custom domain cal.reinglobal.org attached; UnitPost sending domain mail.reinglobal.org created. DNS records not yet added (no Cloudflare DNS tool connected).
**Resume**: <!-- RESUME: confirm v3.0.1 deploy; add Cloudflare DNS records (user yes); switch NEXT_PUBLIC_WEBAPP_URL/NEXTAUTH_URL; verify UnitPost domain; SMTP vars; record v3.0.1 in versions/changelog -->

## 2026-12-21 | Milestone 4 | COMPLETED (v4.0.0)
- Built as 5 PRs (Sonnet implement, Opus review, Sonnet fix), merged on milestone/4-public-team-booking; 5 audits, fixes merged; gates G1–G3 passed.
- Checks: 4,634 tests, web tsc 0, features tsc 89, Biome clean.
**Resume**: <!-- RESUME: confirm M4 deploy + production smoke (team page, booking RR/collective, emails); then /mr-fox-plan M5 with M4 carry list -->

## 2026-12-21 | M4→M5 | post-compact checkpoint
- M4 merged (PR #3, d04ca1c) and deployed; production smoke workflow wf_7fff1fb3-98e running.
<!-- RESUME: read M4 prod smoke result (wf_7fff1fb3-98e), report, give smoke cleanup SQL; then /mr-fox-plan M5 with M4 carry list + owner decisions -->

## 2026-12-22 | Milestone 5 | orchestra build, 3 of 4 workstreams merged
- Next.js 16.4.6, WS1 banner, WS3 hardening and WS4 E2E/docs merged on milestone/5-teams-launch; WS2 rate limiting fixes (d26906d) under adversarial re-verification.
- Checks before WS4 merge: web tsc 0, features tsc 89 (baseline), logo rollback proven on Postgres. Teams E2E fails with the v4.0.1 bug restored.
**Resume**: <!-- RESUME: read workflow wf_d6c7a6f2-cdb result; merge m5/pr2-ratelimit; rebuild; full tests + both E2E specs; /mr-fox-milestone-complete; PR to main; production smoke + x-real-ip gate -->

## 2026-12-22 | Milestone 5 | release candidate, not merged or deployed
- Audit follow-ups merged; last review APPROVE. Own CI workflow added (fork-checks.yml); GitHub Actions has never run here, the owner has to enable it.
- Checks on 7d036be: 4,891 tests pass (both shards exit 0), web tsc 0, features tsc 89 (baseline), build 0, both E2E pass, test files under /api/book answer 404.
- Restore test: the owner restores the daily backup into a new service from the Railway dashboard. The available restore tool swaps the live volume, and point-in-time recovery is off.
**Resume**: <!-- RESUME: get reserved-slug count from owner (AC 8), take Postgres backup, runbook steps 1-6, merge the M5 PR, client address check, production smoke, then mark M5 COMPLETED; require "Fork unit tests" and "Fork web types" on main once both have passed -->

## 2026-12-22 | Milestone 5 | COMPLETED (v5.0.0), live
- PR #5 merged and deployed; client address check and production smoke passed. Record in the M5 plan.
- Owner to do: require "Fork unit tests" and "Fork web types" on main; restore a backup into a new service; Google and Zoom OAuth apps (AC 10).
**Resume**: <!-- RESUME: next is planning M6 from the M5 carry list; finish AC 10 and the restore test once the owner is ready -->

## 2026-12-22 | Milestone 6 | v5.1.0 live, waiting for the owner's invite test
- PR #6 merged (8fcdf39) and deployed (Railway 3f2867df). Both fork checks, the production build, the teams E2E (refused and accepted invite) and the event type status E2E passed. Sign-in, sign-up and health answer 200 on the live site.
- Rollback: Railway deployment 4fa6741b, Postgres backup `pre-m6-v5.1.0`. No migration in this release.
- "Error adding google credentials to DB" in the start log is on every deploy until Google keys are set.
**Resume**: <!-- RESUME: once the owner confirms that a real invite arrived, mark M6 COMPLETED; then M5 AC 10 (Google and Zoom), the restore test, and the optional main ruleset -->

## 2026-12-22 | Milestone 6 | COMPLETED (v5.1.0)
- The owner confirmed that a real invite arrived. It landed in the spam folder, so delivery works but inbox placement doesn't yet.
**Resume**: <!-- RESUME: look into spam placement for mail.reinglobal.org; M5 AC 10 (Google and Zoom); restore test; optional main ruleset -->

## 2026-12-22 | Milestones 7 and 8 | v5.3.0 live, v5.4.0 (7a) release candidate
- M8: PR #9 deployed; Railway service `background-jobs` runs every 5 minutes. The first 12 scheduled runs all passed; no failed requests during the release.
- M7a: built and reviewed on milestone/7a-safe-calendars. The owner has set up the Google and Zoho apps; no calendar is to be connected before 7a is live, and the team waits for 7b.
**Resume**: <!-- RESUME: PR for 7a, owner's OK, merge and deploy; test Google, then Zoho with the owner's account; then 7b (encrypt saved connections); then the Zoom submission -->

## 2026-12-22 | Milestone 7 | v5.4.0 live, v5.5.0 (7b) release candidate
- M7a: PR #10 deployed; 176 checks during the switch, none failed. The owner's Google test comes next, then Zoho.
- M7b: encryption built and reviewed on milestone/7b-encrypt-connections. Off until the key is set; rollout in the runbook.
**Resume**: <!-- RESUME: PR for 7b, owner's OK, then runbook steps A to F; needs the owner's key and backup decisions; then the team connects; then the Zoom submission -->

## 2026-12-22 | Milestone 7 | v5.5.0 live, encryption off
- PR #11 deployed (Railway e27ad474); no failed checks during the switch. Startup log: encryption mode off, no keys. Rollback: v5.4.0, Railway cb9be151.
- Owner's Google test: calendar connected, booking created a working Google Meet call. Connecting Google Calendar now installs Google Meet too; Cal Video is only listed when set up.
**Resume**: <!-- RESUME: owner confirms busy times and cancellation in Google, then tests Zoho; agree a time and second key holder, then runbook steps B to F; then the team connects; then the Zoom submission -->

## 2026-12-27 | Milestone 9a | REIN look and shorter menu
**Done**:
- REIN colours (light and dark), Public Sans and Fraunces, REIN logo and icons; main menu cut to Events, Bookings, Availability, Teams and Settings
- Apps moved into Settings; public page links moved into the profile menu; Developer menu shown to instance admins only (webhooks and API keys stay in search for everyone)
- Data migration clears stored copies of the old default brand colours; custom colours are kept
**Next**:
- Owner OK, then release; afterwards 9b Connections page
**Decisions**:
- Booking page layout is unchanged until 9d; it only takes the new colours and fonts
**Resume**: <!-- RESUME: M9a — PR from claude/kind-fermi-te1gkd once the owner has seen the screenshots -->

## 2026-12-31 | Maintenance | Inherited GitHub schedules removed
- M9a (REIN look, shorter menu) released 2026-12-28 with PR #14.
- Deleted 11 inherited scheduled workflows: about 680 runs a day, all skipping their only step. Railway's background-jobs service runs the jobs this fork needs.
**Resume**: <!-- RESUME: M9b Connections page built on milestone/9b-connections; next review, screenshots, then the owner's OK to release -->
