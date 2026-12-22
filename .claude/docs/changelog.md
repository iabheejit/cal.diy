# Changelog

## v5.5.0 — 2026-12-22 — Encrypted Google, Zoho and Zoom connections (M7b)
Takes effect only once the keys are set, in the order given in `.claude/docs/runbooks/credential-encryption.md`.
- **Saved connections can be encrypted:** the Google Calendar, Zoho Calendar and Zoom tokens of each host.
- **A key that is lost or wrong is an error, not an empty calendar:** hosts with calendars selected for conflicts show no free times, and event creation reports the failure.
- **A broken key setting stops the server from starting** in production. The startup log says whether encryption is off, read-only or on.
- **For operators:** `scripts/credential-encryption.ts` shows the state, encrypts existing rows, decrypts them again and rotates keys.
- **One-click rollback to v5.4.0 ends once rows are encrypted:** decrypt them first (see the runbook).
- **Cal Video is no longer listed** in the event editor and app lists when it is not set up.
- **Connecting Google Calendar also installs Google Meet** when the Meet app is switched on, so hosts can choose it as a location right away.
- Known limits: Office 365 and all other apps, app client secrets and database backups taken earlier are not covered. API v2 cannot read encrypted rows and must not run against the same database.

## v5.4.0 — 2026-12-22 — Google, Zoho and Zoom connections (M7a)
- **A calendar that can't be read no longer counts as free.** If a calendar selected for conflicts can't be read, its host shows no free times until they reconnect it or switch it off. Before, some of these cases could lead to double bookings.
- **Reconnecting repairs a broken connection:** the calendars and the place where bookings are saved move to the new one.
- **Deleted calendars stay in the settings,** marked as no longer found, so they can be switched off.
- **Zoho Calendar:** all Zoho data centres; correct all-day, private and recurring events; calendars shared with the host.
- **Removing an app or an account** also withdraws REIN Cal's access at Google, Zoho or Zoom, unless another connection may still use it.
- **Google Meet:** the event editor says when Meet links can't be created because bookings are not saved to a Google calendar.
- **Cal Video** is no longer offered or used as a default when it is not set up. If an event still uses it, the organizer is warned and guests are not told to expect a Cal Video call.
- **Connection flow and logs hardened** for calendar, video and CRM apps.
- **For operators:** leave `CALCOM_KEYRING_CREDENTIALS_*` unset for now (see `.env.example`).
- Known limits: Office 365, Feishu and Lark hosts stay unbookable after reconnecting until they remove the old connection. API v2 can still add Google Meet without a Google calendar. A user with two Google accounts who removes one keeps that grant at Google and can withdraw it in their Google account.

## v5.3.0 — 2026-12-22 — Scheduled background jobs (M8)
Takes effect once the Railway cron service from `.claude/docs/runbooks/background-jobs.md` is set up.
- **Jobs run every 5 minutes:** queued tasks, meeting webhooks, reminders to organizers about bookings waiting for approval, and travel time zones.
- **Security:** all job addresses now check credentials the same way. Task payloads and webhook secrets are no longer written to the logs.
- **Once, not twice:** overlapping runs no longer send the same webhook or reminder.
- **Travel schedules without an end date** are now applied; before, they were deleted unused. A trip missed for days is applied on the next run.
- **Late is dropped:** webhooks, no-show marks, analytics events and payment emails more than 24 hours overdue are not sent. Payment emails are also skipped for cancelled, rejected or started bookings.
- **Finished tasks are deleted** after 30 days.
- **Webhooks give up after 10 seconds** on an address that does not answer.

## v5.2.0 — 2026-12-22 — Privacy and terms pages, invite-only accounts
- **New pages:** `/privacy` and `/terms`. The terms line on the sign-up and booking pages links to them once both URL variables are set.
- **Sign-up can be closed** with `NEXT_PUBLIC_DISABLE_SIGNUP=true`. It must be set both when the image is built (hides the link) and at run time (blocks the sign-up); Railway variables do both. Only people with a team invite can then create an account. The `disable-signup` feature flag also blocks the invite page, so don't use it for this.
- **Closed means closed:** an email verification code no longer works as an invite, a sign-in link no longer creates an account for an unknown address, and signing in with Google or Microsoft no longer creates an account while sign-up is closed.

## v5.1.1 — 2026-12-22 — Own name and support address
- **Emails use the name and support address of this installation**, set with `NEXT_PUBLIC_APP_NAME` and `NEXT_PUBLIC_SUPPORT_MAIL_ADDRESS`. Before, some support links went to cal.com. Both are needed when the image is built, so changing them needs a new build.
- **Shorter team invite:** no banner image, slogan or sign-off, in every language.
- The sign-in page heading, the welcome question and the sign-in link email also use the app name.
- **Terms line:** the sign-up and booking pages no longer ask people to agree to cal.com's terms. The line returns once `NEXT_PUBLIC_WEBSITE_TERMS_URL` and `NEXT_PUBLIC_WEBSITE_PRIVACY_POLICY_URL` are both set at build time.
- The logo picture at the bottom of emails is now the app name as text.
- Calendar IDs of bookings keep the `@Cal.diy` ending whatever the app is called, so existing calendar events still match.

## v5.1.0 — 2026-12-22 — Honest team invites (M6)
- **"Invite sent" now means that the mail server accepted the email.** If it refuses the message, can't be reached, or emails are switched off, the admin sees an error, nothing is saved, and the address stays in the form for another try.
- **Re-inviting is safe.** If the new email is refused, the link sent earlier keeps working. Before, it was removed first.
- **Accepting while the email is still being sent** is no longer undone when that email then fails.
- **No long waits.** An invite gives up after about 20 seconds when the mail server does not answer.
- Known limits: an email that bounces after the mail server accepted it can't be detected. While email is down nobody can be invited, including people who already have an account.

## v5.0.0 — 2026-12-22 — Teams launch (M5)
- **Invite banner.** People with pending team invites see a banner in the app with the count and a link to Teams. It disappears as soon as the last invite is accepted or declined.
- **Rate limiting.** Without an Unkey key the server now enforces its declared limits itself, per instance: 10 per minute for sign-in, sign-up, password reset, team create and invite, booking and cancel, and 200 per minute for slot lookups, event-type lists and team changes. Visitors who hit the limit on a booking page see a "try again" message. Signed-in actions count per user, sign-in per email and visitor address, and public pages per visitor address. The visitor address comes from the `x-real-ip` header only. Text-message limits stay off.
- **Limits on sign-in and email codes.** Both also have a cap of 200 per minute per visitor address. A limited sign-in or code check now says to wait a minute instead of "Something went wrong" or "invalid code".
- **Recurring bookings with email verification.** A long series no longer runs into the code-check limit halfway through. Every occurrence is still checked; only the same email and code are remembered within one request.
- **Booker email codes.** The code limit counts every spelling of an address as one address, so changing capital letters no longer gives extra guesses, and an account owner's "require verification" setting applies to "User@Example.com" as well as "user@example.com".
- **Double booking closed.** `/api/book/event` ignores the recurring-only fields a caller could send to skip the availability check and book over a busy slot.
- **Recurring series limits.** A recurring booking request is refused with a clear error when it has more occurrences than the event type allows (one if it is not recurring), when it mixes event types, or when it is empty. The `recurringCount` a caller sends is held to the same limit, so a single request cannot ask the calendar for a longer series. Regular series from the booking page and API v2 are unchanged. Known limit: rescheduling the remaining occurrences of an existing series in one request is refused if the owner has since lowered the count or turned recurrence off; the booking page reschedules one booking at a time and is not affected.
- **Rate-limited pages.** App pages no longer retry queries that were rate limited, so one blocked visitor does not make the limit worse. The sign-up switch is read correctly on the login page.
- **Rate limit message when booking.** A booker who hits the limit now sees a translated "Too many booking attempts" message, with the wait time when known, instead of the English server text.
- **Sign-in logging.** Debug logs no longer contain the typed password, 2FA or backup codes, or the access, refresh and id tokens of an OAuth sign-in.
- **Booking API requests without a body** reach validation as before instead of failing with a server error.
- **Team logos.** Uploading a logo is all-or-nothing, so a failed save keeps the old logo. SVG files are refused in the picker and on the server; PNG, JPEG and WebP are accepted.
- **404 for missing event types.** Opening another user's event type, or one that does not exist, now returns a real 404 status instead of 200 with a loading skeleton. The editor no longer shows the skeleton while a page opens.
- **Reserved team URLs.** `forms`, `routing`, `docs`, `pricing` and `legal` can't be used when creating or renaming a team. Teams that already use one keep working.
- **Next.js 16.4.6** (from 16.4.3).
- **Teams end-to-end test.** A browser test covers create team, invite, accept from the banner, round-robin event, and a signed-out booking. It fails if team slots stop loading through tRPC (the v4.0.1 bug).
- Internal: slot lookup resolves team URLs through the shared public team service. Rate limit rejections are logged at most once a minute per limit. Booking API tests moved out of `apps/web/pages`, where they would have been public routes, and a test keeps new ones out. Round robin rescheduling email assertions are awaited, so they now fail the test when they fail.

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
