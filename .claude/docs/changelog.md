# Changelog


## v1.0.0 — 2026-12-21 — Teams backend (M1)
- Create, update and delete plain teams; invite by email (existing users get a pending membership, new emails get a 7-day signup link); accept, decline, leave, remove, change role.
- Roles: OWNER manages everyone, ADMIN manages members, MEMBER reads. The last owner cannot leave or demote themselves.
- Organisations and sub-teams are out of scope and return "not found".
- Invites are rate limited per user; signup links only work for the invited email.
- New `GET /api/health` liveness route; container start now stops if migrations fail.
