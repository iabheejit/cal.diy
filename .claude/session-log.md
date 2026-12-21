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
