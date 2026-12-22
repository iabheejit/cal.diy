# Changelog

## v5.0.0 — 2026-12-22 — Teams launch (M5)
- **Invite banner.** People with pending team invites see a banner in the app with the count and a link to Teams. It disappears as soon as the last invite is accepted or declined.
- **Rate limiting.** Without an Unkey key the server now enforces its declared limits itself, per instance: 10 per minute for sign-in, sign-up, password reset, team create and invite, booking and cancel, and 200 per minute for slot lookups, event-type lists and team changes. Visitors who hit the limit on a booking page see a "try again" message. Signed-in actions count per user, sign-in per email and visitor address, and public pages per visitor address. The visitor address comes from the `x-real-ip` header only. Text-message limits stay off.
- **Limits on sign-in and email codes.** Both also have a cap of 200 per minute per visitor address. A limited sign-in or code check now says to wait a minute instead of "Something went wrong" or "invalid code".
- **Recurring bookings with email verification.** A long series no longer runs into the code-check limit halfway through. Every occurrence is still checked; only the same email and code are remembered within one request.
- **Team logos.** Uploading a logo is all-or-nothing, so a failed save keeps the old logo. SVG files are refused in the picker and on the server; PNG, JPEG and WebP are accepted.
- **404 for missing event types.** Opening another user's event type, or one that does not exist, now returns a real 404 status instead of 200 with a loading skeleton. The editor no longer shows the skeleton while a page opens.
- **Reserved team URLs.** `forms`, `routing`, `docs`, `pricing` and `legal` can't be used when creating or renaming a team. Teams that already use one keep working.
- **Next.js 16.4.6** (from 16.4.3).
- **Teams end-to-end test.** A browser test covers create team, invite, accept from the banner, round-robin event, and a signed-out booking. It fails if team slots stop loading through tRPC (the v4.0.1 bug).
- Internal: slot lookup resolves team URLs through the shared public team service.

## v4.0.1 — 2026-12-21 — Team slots hotfix
- Team booking pages showed no times because slots were requested from API v2, which this fork does not run. They now load from the app itself.
- Expected errors (not found, forbidden, bad input) return their own status code instead of 500.

## v4.0.0 — 2026-12-21 — Public team booking pages (M4)
- Every team now has a public page at `/team/<slug>` with its logo, bio and event types. Members are shown unless the team is private or hides them.
- Clients can book team events at `/team/<slug>/<event>`. Round robin assigns one free host; collective books everyone.
- Team logos are uploaded images (PNG, JPEG or WebP, up to 512 KB); outside image links are no longer accepted.
- Team URLs are unique, and app paths such as `settings` or `api` can't be used as team URLs.
- Opening an event type you can't access now shows a 404 instead of an error page.

## v3.0.1 — 2026-12-21 — Permission hotfix
- Replaced placeholder permission checks that allowed everyone with real team permission checks (bookings, webhooks).
- Production moved to cal.reinglobal.org with email from cal@mail.reinglobal.org.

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
