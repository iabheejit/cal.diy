# Milestone 2: Team management UI
**Created**: 2026-12-21 | **Target**: TBD | **Project**: Cal.diy fork — Teams
**Plan review**: Vikram, REFINE (2026-12-21) — see `.claude/audit-trail.md` "Plan Review — Milestone 2". Edits below are the refinements.

## Objective
Let a signed-in user create a team, edit its profile, manage its members and invites, and accept or decline invites, all from the web app, using the M1 `viewer.teams.*` API. No team event types, no public pages (M3, M4).

## Backend prerequisites (in M2 scope, land first)
These are M1 audit items the UI depends on. They are part of M2, not a separate milestone.

- **P1 — Split `teams.list`.** `TeamRepository.findAllByUserIdIncludeMembership` (packages/features/teams/repositories/TeamRepository.ts) returns accepted and pending memberships in one array, with no `accepted` filter. Change the service/router response to `{ teams: [...accepted], pendingInvites: [...not accepted] }`. A grep of `apps/web` and `packages` found no `teams.list` consumers, so the shape change is safe. This is an internal tRPC route, not a public API v2 endpoint, so the no-breaking-changes rule does not apply.
- **P2 — Single router mount.** Remove the second mount `apps/web/pages/api/trpc/teams/[trpc].ts`, which duplicates `viewer.teams`. Confirm no client calls `/api/trpc/teams` before deleting it.
- **P3 — Pure action-gating helper.** Add to `packages/features/teams/lib/teamRoles.ts` a pure function `getMemberActions({ actorRole, targetRole, isSelf })` returning `{ canChangeRole, canRemove, canLeave, assignableRoles }`. It is built only from the existing `canManageMember` and `canAssignRole`. The UI uses this helper and does not reimplement the rules.
- **P4 — Input hardening in `teams.schema.ts`.** `logoUrl` must be `https://` only (a `javascript:` URL passes `z.string().url()`). `brandColor` and `darkBrandColor` must match `^#[0-9a-fA-F]{6}$` when set. Both are rendered in the UI, so they must not carry arbitrary strings.

## Acceptance Criteria
1. `/teams` shows two sections. **Teams**: the accepted rows from `teams.list().teams`, each with a role badge (MEMBER, ADMIN or OWNER) and a link to `/settings/teams/{id}/profile`. **Pending invites**: rows from `teams.list().pendingInvites`, each with Accept (`teams.acceptInvite`) and Decline (`teams.declineInvite`) buttons, with no link to the team. Both sections have empty states. A "New team" dialog takes name (required, 1–100 chars), slug (optional; the placeholder previews the slugified name, and the server's returned slug is authoritative), and bio (optional, max 1000). On success it navigates to `/settings/teams/{returned id}/profile`. A taken slug shows the server's BAD_REQUEST message inline.
2. `/settings/teams/[id]/profile`: `page.tsx` calls `TeamService.getForMember` server-side. A non-member or a pending invitee gets `notFound()`. A MEMBER gets a read-only view of name, slug, bio, logo URL, brand colours. ADMIN and above get an editable form (name, slug, bio, logo URL, brand colour, dark brand colour) that calls `teams.update`. OWNER also sees a "Delete team" button. It opens a dialog that stays disabled until the user types the exact team name, and then calls `teams.delete` and redirects to `/teams`. Logo is a URL field only; there is no upload.
3. `/settings/teams/[id]/members`: a list of `getForMember().members`, showing name, email, role, and a "Pending" badge when `accepted` is false. For ADMIN and above it also shows `pendingSignups` (email and expiry date), each with a Cancel action that calls `teams.cancelPendingSignup`. An invite form (email, role select) calls `teams.inviteMember` and shows the returned status (`invited_existing_user` or `invited_new_user`). The role select offers only the roles `getMemberActions.assignableRoles` allows. For each member row, `getMemberActions` decides which of these appear: a role select that calls `teams.changeMemberRole`, and a Remove action that calls `teams.removeMember` behind a confirm dialog. On the viewer's own row, only "Leave team" appears, and it calls `teams.leave` behind a confirm dialog for every role. A last-owner error from the server is shown inline.
4. The settings sidebar has a Teams section listing the accepted teams from `teams.list().teams`, each linking to its profile. The main nav has a "Teams" item linking to `/teams`. The sidebar and nav files are to be confirmed at implementation time; the shell lives in `apps/web/modules/shell/`.
5. Every user-visible string in the new or changed files is a `t("key")` call, and each key exists in `packages/i18n/locales/en/common.json`. The check is a grep of the new files against the JSON. Permission logic lives in each `page.tsx`. No permission logic is added to any `layout.tsx`. Existing keys such as `my_teams` and `no_teams` are reused where they fit.
6. **Deferred to M5.** The Playwright two-user smoke (create team, invite existing user, second user accepts, appears as member) is not in M2. Replacement in M2 is the service-level test in the Test Specs section below, which covers the same flow without a browser. Reason: E2E needs a second user fixture and the invite email path, since a failed send rolls the invite back. `CLAUDE.md` also requires asking before running E2E suites, and E2E runs only with the `ready-for-e2e` label.

## Test Specs
- **Backend (Vitest, extend existing files):**
  - `TeamService.test.ts`: `listForUser` (P1) returns accepted rows as `teams` and unaccepted rows as `pendingInvites`.
  - `TeamService.test.ts`: the invite-then-accept flow for an existing user. Invite creates a pending row, `pendingInvites` shows it, `acceptInvite` marks it accepted, `teams` now shows it, and `getForMember` lists the member.
  - `teams.schema.test.ts`: P4 rejects `javascript:` and `http://` logo URLs and non-hex colours, and accepts valid values.
  - `teamRoles.test.ts`: `getMemberActions` over the full matrix of actor (OWNER, ADMIN, MEMBER) × target (OWNER, ADMIN, MEMBER) × self/not-self.
- **UI (Vitest + Testing Library, new):**
  - Delete button stays disabled until the typed name matches exactly.
  - Each row's action visibility follows `getMemberActions`.
  - Accept and Decline call the right mutation.
  - The members page shows no Remove or role-change controls for the viewer's own row.
- **Coverage:** at least 80% for new code, per `testing-coverage-requirements.md`.
- **Checks before push:** `yarn type-check:ci --force`, `yarn biome check --write .`, `TZ=UTC yarn test` on the touched packages.

## Out of Scope
Team event types (M3), public pages (M4), avatar upload pipeline (logo stays a URL field), owner transfer as a separate flow (a role change covers it), Playwright E2E (M5), the partial unique slug index and P2002 mapping (audit items 1 and 8, needed before M4), the transactional last-owner check (audit item 6, see Security Considerations), and pagination of member lists.

## Dependencies
- **M1**, merged. M1 provides `TeamService`, `teams.*`, and `teamRoles.ts`.
- **P1–P4**, above, land first within M2. Criteria 1 and 3 depend on P1 and P3.
- No schema migration is needed in M2.

## Design Considerations
- Mirror the existing settings layout (profile, general). Reuse `@calcom/ui/components/*` direct imports.
- Members list: a table at `md` and up, and stacked cards below `md`. Each card shows the same fields and actions as a table row.
- Destructive actions (Delete team, Remove member, Leave team) always go through a confirm dialog. Delete also requires the typed name.
- Error messages from the server are shown as-is, since the service already writes readable messages.

## Security Considerations
- The server is the authority. The service already enforces ADMIN for update, invite, role change, and remove; OWNER for delete; and `canAssignRole` and `canManageMember` for role rules. UI gating is only for display.
- P4 closes the `javascript:` logo URL and unvalidated colour strings.
- The typed-name delete confirmation is client-side only. The server's OWNER check is the control.
- Pending-signup emails are returned only to ADMIN and above, which `getForMember` already enforces.
- The last-owner check is count-then-mutate, so it has a race (audit item 6). Accepted for M2 because it needs two owners acting at the same moment, and the UI does not make it more likely. Tracked for M3.

## Known Limits (stated)
- `getForMember` returns all members with no bound, and `teams.list` is unbounded. Accepted for M2 because teams are assumed to have tens of members, not thousands. Pagination is a candidate for M5 hardening.
- Rollback on a failed invite email can mask the original error (audit item 5). Not changed in M2.
- SMTP is awaited in the request with no timeout (audit item 12). Not changed in M2.

## Milestone Sizing
Too much for one sitting, but right as one milestone. Work in three ordered slices, each ending with type-check and tests green:
1. Backend prerequisites P1–P4, with their tests.
2. `/teams` list, New team dialog, nav item, and settings sidebar section.
3. Settings profile page, then members page.

PR size is not split for size. The owner waived the 500-line cap for this hard fork.

## Deviations recorded at the M2 audit (Kavitha)
Logged against the plan as written. Each item is open unless marked otherwise.
- **P2 not done.** `apps/web/pages/api/trpc/teams/[trpc].ts` still exists. `packages/trpc/react/shared.ts` routes the `teams` sub-router to `/api/trpc/teams`, so removing the mount breaks the client. `apps/web/playwright/lib/testUtils.ts` also calls `/api/trpc/teams/createInvite` directly. The owner's waiver covered the 500-line PR cap, not this item. Needs an owner decision: (a) drop `teams` from `shared.ts` and update the Playwright helper, then delete the mount, or (b) keep the mount and accept it as debt.
- **Criterion 1, Pending invites empty state missing.** The section is hidden when empty. Skipped stub in `apps/web/modules/teams/views/teams-listing-view.test.tsx`.
- **Criterion 3, last-owner error shown as a toast, not inline.** `apps/web/modules/teams/views/team-members-view.tsx`. Skipped stub in `apps/web/modules/teams/views/team-members-view.test.tsx`.
- **Criterion 3, invite role select uses `getInvitableRoles`, not `getMemberActions.assignableRoles`.** Invites have no target row, so the helper does not apply. Accepted unless the owner objects.
- **Unplanned in M2:** `requirePlainTeam` in `TeamService` (org and sub-team rejection, an extra lookup on every role check), `TeamSettingsTabs.tsx`, `getInvitableRoles`. Covered by tests, not by the plan.
- **Coverage below the 80% rule.** Measured 47% statements over `apps/web/modules/teams`, `packages/features/teams` and the teams router. Untested: profile view, members view, `InviteMemberForm`, `NewTeamDialog`, `loadTeamSettingsPage`.
- **Criterion 6 (Playwright smoke) deferred to M5** as planned.
