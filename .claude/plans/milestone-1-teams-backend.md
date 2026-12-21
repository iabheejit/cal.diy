# Milestone 1: Teams backend (data, service, API)
**Created**: 2026-12-21 | **Target**: 2026-12-22 | **Project**: Cal.diy fork — Teams

## Objective
Give Cal.diy a working, FOSS team domain layer — create/manage teams, invite and manage members with roles — exposed over tRPC, so the UI milestones (2–5) only have to render it.

## Acceptance Criteria
1. `TeamService.create` (unit describe "create") slugifies the name (`"  My New Team "` → `my-new-team`), rejects a slug already taken, and passes `ownerId` to `TeamRepository.createWithOwner`. VERIFIED BY: the unit test for the service call, plus code review of `TeamRepository.createWithOwner` confirming its nested `create` writes `{ role: OWNER, accepted: true }` for the creator. The Prisma write itself is not unit-tested.
2. Non-members and pending invitees get NOT_FOUND from every team read or write: `getForMember`, `update`, `delete`, `inviteMember`, `cancelPendingSignup`, `removeMember`, `changeMemberRole`, `leave` (unit describe "access control"; pending-invitee and non-member-write cases are in the required test additions below). Members can read; MEMBER never sees `pendingSignups`; ADMIN+ can update and invite; only OWNER can delete.
3. `inviteMember` (unit describe "inviteMember"):
   - existing user email → membership with `accepted=false` and the requested role; `sendInvite` called with link `WEBAPP_URL/teams`;
   - unknown email → `VerificationToken` with `teamId` set, `expiresInDays: 7`, and `expires` within 7 days of now (assertion to add); `sendInvite` link is `WEBAPP_URL/signup?token=…`;
   - re-inviting the same unknown email leaves exactly one token for that (email, team);
   - already accepted member → BadRequest "already a member"; already pending → BadRequest "already been invited";
   - ADMIN cannot invite an OWNER; MEMBER cannot invite anyone.
4. Role rules (unit describes "removeMember", "leave", "changeMemberRole"):
   - ADMIN cannot remove, or change the role of, another ADMIN or an OWNER (`changeMemberRole` admin-on-admin case is an addition below);
   - OWNER can manage anyone;
   - the last accepted OWNER cannot leave or demote themselves (tested in "leave" and "changeMemberRole");
   - the last-owner guard in `removeMember` is a defensive check with no permitted path that reaches it; it is VERIFIED BY code review of `assertNotLastOwner` call sites, and its test title must not claim more than its assertion.
5. Invitees can accept (sets `accepted=true`) or decline (deletes membership) only a pending invite; accepting with no pending invite is NOT_FOUND (unit describe "accepting and declining invites").
6. Removing a member also deletes that user's `Host` rows on the team's event types (`MembershipRepository.deleteByUserIdAndTeamId`, transaction with `host.deleteMany` filtered by `eventType.teamId`). Deleting a team also deletes its `VerificationToken` rows (`TeamRepository.delete`). VERIFIED BY code review at those two methods; no unit test covers repository writes in M1.
7. Invite email failure does not leave orphaned state. If `inviteNotifier.sendInvite` throws, `inviteMember` removes the row it just created (the membership for an existing user, or the token for a new user) and rethrows, so a retry is possible. Unit test (addition below) for both paths. Verified by unit test.
8. The `viewer.teams.*` tRPC router is mounted and complete: `list, get, create, update, delete, inviteMember, cancelPendingSignup, acceptInvite, declineInvite, removeMember, changeMemberRole, leave` in `packages/trpc/server/routers/viewer/teams/_router.tsx`; mounted in `viewer/_router.tsx`; `teams` entry in `ENDPOINTS` (`packages/trpc/react/shared.ts`); served by `apps/web/pages/api/trpc/teams/[trpc].ts`. VERIFIED BY reading those files and by the schema tests below.
9. Verification commands:
   - `TZ=UTC yarn vitest run packages/features/teams` passes (including the required additions);
   - `yarn type-check:ci --force` on the branch shows no errors that are absent from a `main` baseline (diff the two logs, per `ci-type-check-first.md`);
   - `yarn biome check <each touched file>` reports no errors.
10. Coverage: the new files under `packages/features/teams/` and `packages/trpc/server/routers/viewer/teams/` have coverage reported. Any new file below 80% is listed with its reason in the M1 audit, not left out.

## Approach
- Vertical slice in `packages/features/teams/` (repositories, services, lib, di) per repo architecture rules; DI via `bindModuleToClassOnToken` + `getTeamService()` container.
- Prisma stays inside repositories: new `TeamRepository`, `TeamInviteTokenRepository`; write methods added to existing `MembershipRepository`.
- Role rules isolated in `lib/teamRoles.ts` (pure functions) so UI can reuse them.
- Email via existing `sendTeamInviteEmail` template behind an `ITeamInviteNotifier` interface (testable, swappable).
- Errors via `ErrorWithCode` → auto-converted to TRPCError by `errorConversionMiddleware`. No `include` in Prisma queries (use `select`).
- New-user invites reuse the existing signup token flow (`selfHostedHandler` already creates the membership from `VerificationToken.teamId`).
- No schema changes: `Team`, `Membership`, `Host`, `VerificationToken.teamId` already exist.
- Scope: plain teams only (`parentId = null`, `isOrganization = false`). Organizations stay removed.

## Files Affected
- `packages/features/teams/{repositories,services,lib,di}/*` (new)
- `packages/features/membership/repositories/MembershipRepository.ts` (write methods)
- `packages/features/di/tokens.ts` (register `TEAM_DI_TOKENS`)
- `packages/trpc/server/routers/viewer/teams/{_router.tsx,teams.schema.ts}` (new), `viewer/_router.tsx`
- `packages/trpc/react/shared.ts`, `apps/web/pages/api/trpc/teams/[trpc].ts`

## Milestone Sizing
Roughly 1,100 lines across about 25 files. Vikram recommended splitting into PR 1a/1b/1c to fit the CLAUDE.md 500-line cap. **Owner decision (2026-12-21): this repo is a hard fork and the PR size cap does not apply**, so M1 ships as one PR. Criterion 9 still applies to the whole change.

## Tests Required
- `packages/features/teams/services/TeamService.test.ts` — in-memory fakes for repositories/notifier covering criteria 1–5 (already drafted).
- Required additions to `TeamService.test.ts`:
  - pending invitee gets NOT_FOUND from `getForMember` and `update`;
  - a non-member gets NOT_FOUND from `update`, `delete`, `inviteMember`, `removeMember`, `changeMemberRole`, `leave`;
  - unknown-email invite: `expiresInDays` is 7 and `expires` is within 7 days of now;
  - ADMIN cannot change the role of another ADMIN;
  - criterion 7: notifier rejects → `inviteMember` rejects and the membership (existing user) or token (new user) is absent afterwards, for both paths;
  - rename the "never the last one" test to match what it asserts, or add the assertion.
- `packages/trpc/server/routers/viewer/teams/teams.schema.test.ts` (new): rejects an empty team name, a malformed invite email, and a non-integer `teamId`.
- Router handlers are thin pass-throughs to the service and get no unit test in M1; this gap is recorded in the M1 audit (criterion 10).
- Type check + Biome on touched files (criterion 9).

## Out of Scope
- Any UI (M2–M4), team event type behaviour (M3), public pages/slots (M4).
- Organizations, sub-teams, PBAC custom roles, billing, SAML/SCIM, team-level webhooks/API keys.
- Accepting invites at login for existing users (M5).
- Retry or queueing of invite emails (a failed send returns an error; see criterion 7).

## Dependencies
- Existing `Team`/`Membership`/`Host`/`VerificationToken` schema; `sendTeamInviteEmail` in `@calcom/emails/organization-email-service` (already imported by `EmailTeamInviteNotifier`).
- Email transport configured on the deployment for invites to actually send (see Operational Considerations).
- Touches `packages/features`, `packages/trpc`, and `apps/web`. `CLAUDE.md` asks for approval on changes spanning multiple packages; this is the implementation the owner approved.
- Repository import from another feature: `TeamService` imports `MembershipRepository` and `UserRepository` directly. Accepted for M1; flagged for the architecture audit (feature boundaries rule).

## Design Considerations
- Role ranking and permission rules are pure functions in `lib/teamRoles.ts`, so the UI can reuse them and they can be tested without fakes.
- `requireRole` is the single gate for mutations. Repositories hold no business logic.
- Error classes follow `ErrorWithCode` in the service and repositories, per `quality-error-handling.md`.

## Security Considerations
- Authorization is enforced in the service, not the router; every mutation calls `requireRole` or `requirePendingInvite`.
- Pending invitees and strangers get identical NOT_FOUND to avoid leaking team existence.
- Invite tokens: 32 random bytes (hex), 7-day expiry, single active token per email+team. Tokens are stored as plain text in `VerificationToken`, matching the existing signup-token pattern. The token travels in a query string; accepted for M1.
- Invite status (`invited_existing_user` vs `invited_new_user`) reveals whether an email has an account. Only ADMIN+ can call `inviteMember`, and they can already learn this by inviting. Accepted.
- Member emails are returned only to accepted members; pending-signup emails only to ADMIN+.

## Operational Considerations
- No new env vars or migrations.
- Invite emails need the existing email transport env (`EMAIL_SERVER_*`, `EMAIL_FROM`) on Railway, which is currently unset.
- Correction: a send failure is not silent. `EmailTeamInviteNotifier.sendInvite` has no catch, so the mutation throws to the caller. Criterion 7 removes the just-written row first, so the admin sees an error and can retry once SMTP is configured. Configuring SMTP is tracked in M5.

## Fundability / Demo Value
A concrete, checkable demo at the end of M1: against a Railway deployment (or the test suite), one owner creates a team, invites a registered user and a new email, the registered user accepts, and a removed member loses their Host rows on the team's event types. Each step is a tRPC call on `viewer.teams.*`, which is what Milestones 2–5 will render.
