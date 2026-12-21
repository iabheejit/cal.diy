# Milestone 4: Public team booking pages
**Created**: 2026-12-21 | **Target**: TBD | **Project**: Cal.diy fork — Teams

## Objective
Anyone can open `/team/{slug}` and book a team event, with slots computed across hosts.

## Acceptance Criteria
1. `/team/[slug]` shows team name, logo, bio and its non-hidden event types (respects `isPrivate`, `hideBookATeamMember`).
2. `/team/[slug]/[type]` renders the Booker for a team event.
3. `slots/util.ts getEventTypeId` resolves `isTeamEvent` by team slug (today it ignores the flag and returns NOT_FOUND).
4. Round-robin booking assigns one available host via `getLuckyUser`; collective booking requires all hosts free and invites all; booking emails/calendar events go to the right hosts.
5. Integration tests for slot lookup by team slug and a round-robin + collective booking.

## Out of Scope
Org domains, embeds-specific team routing, instant meetings.

## Dependencies
M3.
