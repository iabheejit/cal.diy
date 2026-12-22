# Orchestra — Milestone 5 (Teams launch)
**Backend**: inline workers (isolated worktrees) | **Milestone branch**: milestone/5-teams-launch | **Owner go**: 2026-12-22, "Build end to end use orchestra"

| WS | Scope | Branch | Owns | Status |
|---|---|---|---|---|
| 1 | Invite banner (AC 1) | m5/pr1-banner | shell banners, TeamInviteBanner, TopBanner default variant | MERGED |
| 2 | Rate limiting (AC 2) | m5/pr2-ratelimit | packages/lib rate-limit files, auth/booking/slots limit call sites, error middleware | IN REVIEW (fixes d26906d) |
| 3 | Hardening (AC 4-8) | m5/pr3-hardening | team logo, ImageUploader, event-types/[type], slots util/DI, reserved slugs | MERGED |
| 4 | E2E and docs (AC 6 status test, 9, 11) | m5/pr4-e2e-docs | apps/web/playwright, playwright.config.ts, .claude/docs | MERGED |

**Orchestrator owns**: yarn.lock and the Next.js upgrade (AC 13, branch m5/next-upgrade), common.json merges, plan, milestones, merges, release (AC 12).
**Merge gate**: judge review plus tests, then `--no-ff` into the milestone branch. Audits run once on the merged result.
**Open release gates**: on production, a forged `x-real-ip` is overwritten and two networks arrive as two different addresses (roll back if not); owner runs the reserved-slug count.
