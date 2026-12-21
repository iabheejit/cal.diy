# Milestone 5: Teams launch — invite polish, E2E, production deploy
**Created**: 2026-12-21 | **Target**: TBD | **Project**: Cal.diy fork — Teams

## Objective
Ship Teams to the Railway deployment with a complete invite experience and E2E coverage.

## Acceptance Criteria
1. Existing users who follow an invite link while logged out are sent to login and land on `/teams` with the invite visible; a header banner shows pending team invites.
2. SMTP configured on Railway (`EMAIL_SERVER_*`, `EMAIL_FROM`) and an invite email verifiably delivered.
3. Playwright E2E: create team → invite → accept → create round-robin event → book from `/team/{slug}/{type}` as anonymous user.
4. Milestone branch merged to `main`; Railway deploy SUCCESS; smoke test on the live URL.
5. Docs: `.claude/docs/api/teams.md`, architecture ADR, changelog entry.

## Out of Scope
Organizations, billing, SSO.

## Dependencies
M1–M4.

## Operational Considerations
New Railway env vars for SMTP; migrations: none expected.
