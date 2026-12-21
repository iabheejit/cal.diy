# Changelog

## v3.0.0 — 2026-12-21 — Team event types and host assignment (M3)
- Team admins and owners can create event types for a team from the **New** menu, choosing **Collective** (everyone attends) or **Round robin** (one host per booking).
- New **Assignment** tab: pick hosts or assign all team members, and set priority and weight for round robin. New members join "assign all" events automatically.
- Only accepted members can be hosts. An event type cannot be moved between users and teams, and you can only attach schedules you own.
- Private teams no longer show their members on public booking pages to outsiders. Webhook secrets are hidden from plain team members.
- Fixed a caching bug where the event types, availability and event type editor pages could show one user's data to another.

## v2.0.0 — 2026-12-21 — Team management UI (M2)
- New **Teams** page in the main navigation: your teams, plus pending invites you can accept or decline.
- Team settings (`/settings/teams/{id}/profile` and `/members`): edit name, URL, bio, logo and colours; invite by email with a role; change roles, remove members, leave a team; cancel pending signup links. Owners can delete a team after typing its name.
- Errors show next to the field or inside the dialog that caused them; role pickers are labelled for screen readers.
- Team names, time zones, week start and theme are validated on the server; expired invite links are no longer listed.


## v1.0.0 — 2026-12-21 — Teams backend (M1)
- Create, update and delete plain teams; invite by email (existing users get a pending membership, new emails get a 7-day signup link); accept, decline, leave, remove, change role.
- Roles: OWNER manages everyone, ADMIN manages members, MEMBER reads. The last owner cannot leave or demote themselves.
- Organisations and sub-teams are out of scope and return "not found".
- Invites are rate limited per user; signup links only work for the invited email.
- New `GET /api/health` liveness route; container start now stops if migrations fail.
