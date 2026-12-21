# Milestone 3: Team event types and host assignment
**Created**: 2026-12-21 | **Target**: TBD | **Project**: Cal.diy fork — Teams

## Objective
Admins can create round-robin and collective event types for a team and choose which members host them.

## Acceptance Criteria
1. Create-event-type dialog offers "Personal" or any team where the user is ADMIN+; for teams it requires a scheduling type (Round robin / Collective).
2. Event types list groups events by personal + each team (existing `getUserEventGroups`/`getEventTypesFromGroup` handlers wired back up).
3. Event type editor shows a working **Assignment** tab (replacing the `() => null` stub in `EventTeamAssignmentTab`): scheduling type, host picker from accepted members, "assign all members", fixed vs round-robin hosts, priority/weight for round robin.
4. Saving persists `Host` rows and `schedulingType`; only ADMIN+ of the team can edit team event types.
5. Unit tests for host update logic; existing `getLuckyUser` / `computeTeamData` tests still pass.

## Approach
Rebuild the Assignment tab fresh in `apps/web/modules/event-types/components/tabs/assignment/` using existing host handlers (`getHostsForAssignment`, `searchTeamMembers`); reuse `teamRoles` for gating.

## Out of Scope
Managed event types, attribute-based routing, routing forms, host groups.

## Dependencies
M1, M2 (teams must exist to attach events).
