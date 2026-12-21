# Milestone 2: Team management UI
**Created**: 2026-12-21 | **Target**: TBD | **Project**: Cal.diy fork — Teams

## Objective
Let users create and run teams from the web app using the M1 API.

## Acceptance Criteria
1. `/teams` lists the user's teams (role badge) and pending invites with Accept/Decline; a "New team" flow (name, URL slug, bio) creates a team and lands on its settings.
2. `/settings/teams/[id]/profile`: ADMIN+ edit name, slug, bio, logo, brand colours; OWNER sees "Delete team" with typed confirmation; MEMBER sees read-only view.
3. `/settings/teams/[id]/members`: member list (name, email, role, pending state); ADMIN+ can invite by email with role, change roles, remove members, cancel pending signups; actions hidden/disabled where `teamRoles` forbids them; "Leave team" for everyone.
4. Settings sidebar shows a Teams section listing the user's teams; main nav shows "Teams".
5. Every UI string is in `packages/i18n/locales/en/common.json`; permission checks live in `page.tsx`, never `layout.tsx`.
6. Playwright smoke: create team → invite existing user → second user accepts → appears as member.

## Approach
App Router pages under `apps/web/app/(use-page-wrapper)/settings/(settings-layout)/teams/` and `apps/web/app/(use-page-wrapper)/teams/`; tRPC hooks in `apps/web/modules/teams/`; UI from `@calcom/ui/components/*` direct imports.

## Out of Scope
Team event types (M3), public pages (M4), avatars upload pipeline beyond existing logo URL field.

## Dependencies
M1.

## Design Considerations
Mirror existing settings pages (profile, general) for layout; mobile-friendly tables; destructive actions use confirm dialogs.
