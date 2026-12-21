# Version History
| Version | Date | Milestone | Changes | Files Modified |
|---------|------|-----------|---------|----------------|
<!-- v{major}.{minor}.{patch}: major=milestone, minor=progress, patch=fix -->
| v0.0.0 | 2026-12-21 | — | Baseline: upstream Cal.diy fork, deployed to Railway | — |
| v1.0.0 | 2026-12-21 | M1 | Teams backend: TeamService, repositories, viewer.teams tRPC, role rules; audit fixes (org scope, invite rate limit, token-email binding, health route) | packages/features/teams, packages/trpc/.../teams, selfHostedHandler, scripts/start.sh |
| v2.0.0 | 2026-12-21 | M2 | Team management UI: /teams listing + pending invites, team profile and members settings, nav + settings sidebar; audit fix pass (lean queries, input validation, inline errors, a11y) | apps/web/modules/teams, apps/web/app/.../teams, packages/features/teams, packages/trpc/.../teams, packages/ui VerticalTabItem, common.json |
| v3.0.0 | 2026-12-21 | M3 | Team event types and host assignment: real team permissions, create dialog with Collective/Round robin, Assignment tab, host persistence rules, assign-all host sync; audit fixes (IDOR, owner immutability, schedule ownership, private-team masking, webhook secret masking, per-user page caches) | packages/features/{teams,host,eventtypes}, packages/trpc/.../eventTypes, apps/web/modules/event-types, apps/web/app/.../{event-types,availability}, common.json |
| v3.0.1 | 2026-12-21 | Hotfix | Replaced always-allow PermissionCheckService stubs with TeamPermissionService (bookings, webhooks, pbac, misc); webhook DI binding fix; production moved to cal.reinglobal.org with UnitPost SMTP | packages/features/{bookings,webhooks,di,users}, packages/trpc/.../{bookings,webhook}, pbacProcedures |
| v3.1.0 | 2026-12-21 | M4 | M4 started: plan reviewed (Vikram REFINE, fixes applied); branch milestone/4-public-team-booking | .claude/plans/milestone-4-public-team-booking.md |
