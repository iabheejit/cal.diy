# Milestone 3: Team event types and host assignment
**Created**: 2026-12-21 | **Target**: TBD | **Project**: Cal.diy fork — Teams

## Objective
Admins can create round-robin and collective event types for a team and choose which members host them.

## Acceptance Criteria
(Refined after Vikram's plan review, 2026-12-21.)
0. **Real permissions (prerequisite).** The stubbed `PermissionCheckService` copies on the event-type paths (`eventTypes/util.ts`, `heavy/create.handler.ts`, `getUserEventGroups.handler.ts`, `teamAccessUseCase.ts`, `utils/permissionUtils.ts`) are replaced by one real implementation backed by accepted memberships: `*.read` needs MEMBER+, create/update/delete need ADMIN+ (the procedure's fallback roles). Tests: a MEMBER and a non-member get FORBIDDEN on team event-type update; an ADMIN passes.
1. `CreateEventTypeDialog` offers "Personal" plus each team whose `canCreateEventType` is true (ADMIN/OWNER only). Choosing a team requires Collective or Round robin; the create handler rejects a team event without a scheduling type or with MANAGED, and rejects a MEMBER. Tests cover both the dialog and the handler.
2. `getUserEventGroups` returns the personal group plus one group per accepted team membership (pending invites excluded), with `canCreateEventType` false for MEMBER and true for ADMIN/OWNER. Test asserts this.
3. The `EventTypeWebWrapper.tsx` stub is replaced by `apps/web/modules/event-types/components/tabs/assignment/EventTeamAssignmentTab.tsx` (also exporting `EventTeamAssignmentTabCustomClassNames`, fixing the platform type import). It contains: scheduling type (Collective / Round robin), "Assign all members" toggle, host picker from accepted members, fixed vs round-robin hosts for Round robin, priority and weight (weights toggle). Each control has an RTL test.
4. Saving writes `Host` rows that exactly match the submitted list and writes `schedulingType`; Collective forces every host fixed; `assignAllTeamMembers` expands to all accepted members server-side; MANAGED/null scheduling type is rejected for team events. Host-write logic lives in a pure, unit-tested function.
5. `getLuckyUser.test.ts` (19) and `computeTeamData.test.ts` (9) still pass.

No schema change is needed: `Host`, `EventType.schedulingType` and `assignAllTeamMembers` already exist.

## Approach
Rebuild the Assignment tab fresh in `apps/web/modules/event-types/components/tabs/assignment/` using existing host handlers (`getHostsForAssignment`, `searchTeamMembers`); reuse `teamRoles` for gating.

## Out of Scope
Managed event types, attribute-based routing, routing forms, host groups, per-host locations and schedules, the platform atoms Assignment wrapper (type fix only), stubbed permission checks outside the event-type paths (other routers keep their stubs; listed for the M3 audit).

## Sequencing decision
Vikram recommended splitting into M3a (permissions + create) and M3b (assignment + persistence). The owner asked for M3 end to end, and this fork has no PR-size limit, so M3 stays one milestone built as four parallel file groups: permissions, host persistence, create dialog, assignment tab.

## Dependencies
M1, M2 (teams must exist to attach events).

## Deviations (Kavitha audit, 2026-12-21)
- AC0 scope: `packages/features/eventtypes/lib/getEventTypesByViewer.ts` and `getPublicEvent.ts` still declare the stub `PermissionCheckService`. Both live in the event-type domain, so the "13 files outside event-type paths" note is wrong for these two. `getEventTypesByViewer` feeds `viewer.eventTypes.getByViewer` (bulk-actions list), where `getTeamIdsWithPermission` returns `[]`, so team profiles come back `readOnly`. The main listing uses `getUserEventGroups` (real). Carried to the owner; not fixed in the audit pass.
- AC0 scope: `getActiveOnOptions.handler.ts` still has a `listOtherTeamHandler` stub that returns `[]`.
- Undisclosed additions in the M3 diff: `rescheduleWithSameRoundRobinHost` toggle (EventTeamAssignmentTab), `revalidateEventTypesList()` calls in the team views and NewTeamDialog, a rate limit on `getUserEventGroups`, and removal of the dangling `./add-members-switch/AddMembersWithSwitchPlatformWrapper` export from `packages/platform/atoms/package.json` (the target file does not exist).
- i18n: `team_event_type_requires_rr_or_collective` is in common.json but no code reads it (the server message is an English literal). Remove or wire it in the next pass.
- AC3 coverage: the priority control has no RTL test (PriorityDialog is mocked to null). Skipped stub added in `EventTeamAssignmentTab.test.tsx`.
- AC4 coverage: duplicate userIds in the submitted hosts are not deduped before the Host write. Skipped stub added in `buildHostsWrite.test.ts`. This is an open defect, not a test gap.
