# `viewer.teams.*` tRPC procedures

Source: `packages/trpc/server/routers/viewer/teams/_router.tsx` (router), `teams.schema.ts` (input), `packages/features/teams/services/TeamService.ts` (rules). Reached over tRPC at `/api/trpc/teams/<procedure>`; there is no public REST API for teams.

This describes v5.0.0, plus the `inviteMember` email failure reporting added after it. Every rate-limited call site in the app is listed in [rate-limits.md](rate-limits.md).

## Conventions

- **Auth.** Every procedure is an `authedProcedure`. A signed-out call fails with `UNAUTHORIZED` (401).
- **Roles.** `MEMBER` < `ADMIN` < `OWNER`. "Requires ADMIN" means ADMIN or OWNER. Only **accepted** members count: a pending invitee, a stranger and a missing team all get `NOT_FOUND`, so team existence is not leaked.
- **Plain teams only.** Organisations and sub-teams share the `Team` table and are treated as not found.
- **Errors.** Services throw `ErrorWithCode`; `errorConversionMiddleware` turns it into a `TRPCError` with the matching HTTP status (`BadRequest` 400, `Forbidden` 403, `NotFound` 404). Several `BAD_REQUEST` messages are translation keys that the UI passes through `t()` (listed below).
- **Rate limits.** `core` is 10 calls per 60 s, `common` is 200 per 60 s, both counted per user and per server process. Going over returns `TOO_MANY_REQUESTS` (429). With `UNKEY_ROOT_KEY` set, Unkey enforces the same limits instead. The limiter is off when `NEXT_PUBLIC_IS_E2E=1`. `list` and `get` are not limited.
- **Common input.** `teamId` is a positive integer up to the Postgres int maximum.

## Shared output shapes

`TeamDto`: `id`, `name`, `slug` (string or null), `bio`, `logoUrl`, `brandColor`, `darkBrandColor`, `theme`, `timeZone`, `weekStart`, `timeFormat` (12, 24 or null), `isPrivate`, `hideBookATeamMember`, `createdAt`.

## Procedures

### `list` (query)
- **Input:** none.
- **Output:** `{ teams, pendingInvites }`. `teams` are the caller's accepted plain teams, each a `TeamDto` plus `role` and `accepted`. `pendingInvites` are the unaccepted ones, reduced to `id`, `name`, `slug`, `logoUrl`, `role` so a pending invite does not expose team settings.
- **Role:** any signed-in user. **Errors:** none beyond auth. **Rate limit:** none.

### `get` (query)
- **Input:** `{ teamId }`.
- **Output:** `{ team: TeamDto, role, members, pendingSignups }`. `members` have `id`, `name`, `username`, `email`, `avatarUrl`, `role`, `accepted`. `pendingSignups` (`email`, `expires`, for people without an account) is filled only for ADMIN and above, otherwise `[]`, and lists each email once, with its newest token.
- **Role:** MEMBER. **Errors:** `NOT_FOUND`. **Rate limit:** none.

### `create` (mutation)
- **Input:** `{ name, slug?, bio? }`. `name` is trimmed, 1 to 100 characters, no `<` or `>`. `slug` is optional, up to 100 characters, and defaults to the name; it is slugified. `bio` up to 1000 characters.
- **Output:** `TeamDto`. The caller becomes an accepted OWNER.
- **Role:** any signed-in user.
- **Errors:** `BAD_REQUEST` `team_slug_reserved` (a reserved word, including the write-only words `forms`, `routing`, `docs`, `pricing`, `legal`), `slug_taken`, "Team URL can't be empty"; `TOO_MANY_REQUESTS`.
- **Rate limit:** `core`, key `teamCreate:<userId>`.

### `update` (mutation)
- **Input:** `{ teamId, name?, slug?, bio? (nullable), brandColor? and darkBrandColor? (`#rrggbb`, nullable), theme? (nullable), timeZone?, weekStart?, timeFormat? (12, 24 or null), isPrivate?, hideBookATeamMember? }`. `timeZone` must be an IANA name (offsets are refused) and is stored as ICU resolves it. `weekStart` is a weekday name.
- **Output:** `TeamDto`.
- **Role:** ADMIN.
- **Errors:** `NOT_FOUND`, `FORBIDDEN`, `BAD_REQUEST` `team_slug_reserved` or `slug_taken` when the URL changes. Sending the team's current slug back is accepted even if the word was reserved later, so unrelated edits to such a team still work.
- **Rate limit:** `common`, key `teamMutation:<userId>`.

### `uploadLogo` (mutation)
- **Input:** `{ teamId, logo }`, a data URL of at most 800,000 characters.
- **Output:** the updated `TeamDto`. The image row and `logoUrl` change in one database transaction; if the team update fails the previous logo and `logoUrl` stay.
- **Role:** ADMIN.
- **Errors:** `BAD_REQUEST` `team_logo_invalid_format`, `team_logo_too_large` (over 512 KB decoded), `team_logo_invalid_type` (only PNG, JPEG and WebP are accepted, so SVG is refused). Plus `NOT_FOUND`, `FORBIDDEN`.
- **Rate limit:** `common`, key `teamMutation:<userId>`.

### `removeLogo` (mutation)
- **Input:** `{ teamId }`. **Output:** `TeamDto` with `logoUrl: null`. The image row is deleted first so the old URL stops resolving.
- **Role:** ADMIN. **Errors:** `NOT_FOUND`, `FORBIDDEN`. **Rate limit:** `common`, `teamMutation:<userId>`.

### `delete` (mutation)
- **Input:** `{ teamId }`. **Output:** `{ teamId }`. Deletes the logo row and the team.
- **Role:** OWNER. **Errors:** `NOT_FOUND`, `FORBIDDEN`. **Rate limit:** `common`, `teamMutation:<userId>`.

### `inviteMember` (mutation)
- **Input:** `{ teamId, email, role? }`. `role` defaults to `MEMBER`. The email is lowercased.
- **Output:** `{ status: "invited_existing_user" }` (a pending membership is created and a mail links to `/teams`) or `{ status: "invited_new_user" }` (a 7-day signup token is created; earlier tokens for that email are removed only after the mail server accepts the new mail). Success means the mail server accepted the message (with local sendmail, that sendmail took it). Later bounces are not seen.
- **Role:** ADMIN. Only an OWNER may invite an OWNER.
- **Errors:** `FORBIDDEN`; `BAD_REQUEST` "is already a member of this team" or "has already been invited to this team" (these answers reveal to admins whether an email has an account, accepted as D2); `NOT_FOUND`; `INTERNAL_SERVER_ERROR` `team_invite_email_failed` (a translation key) when the email could not be built or sent: the server refused it or could not be reached, it did not accept it within 20 seconds, the `emails` kill switch is on, or the address ends in `@sms.cal.com`. The membership or token created by the call is removed (a membership accepted in the meantime stays, and so does an earlier signup token). The response carries no mail server text; the server logs only the mail error's code and SMTP response code. A server that accepts the message after the 20 seconds delivers a signup link that no longer works.
- **Rate limit:** `core`, key `teamInvite:<userId>`.

### `cancelPendingSignup` (mutation)
- **Input:** `{ teamId, email }`. **Output:** `{ email }`. Deletes the signup token for that email.
- **Role:** ADMIN. **Errors:** `NOT_FOUND`, `FORBIDDEN`. **Rate limit:** `common`, `teamMutation:<userId>`.

### `acceptInvite` (mutation)
- **Input:** `{ teamId }`. **Output:** `{ teamId }`. Marks the caller's pending membership accepted and adds them to "assign all members" event types; a failure of that second step is logged and does not undo the accept.
- **Role:** the invited user. **Errors:** `NOT_FOUND` when there is no pending invite. **Rate limit:** `common`, `teamMutation:<userId>`.

### `declineInvite` (mutation)
- **Input:** `{ teamId }`. **Output:** `{ teamId }`. Deletes the pending membership.
- **Role:** the invited user. **Errors:** `NOT_FOUND`. **Rate limit:** `common`, `teamMutation:<userId>`.

### `removeMember` (mutation)
- **Input:** `{ teamId, memberUserId }`. **Output:** `{ memberUserId }`.
- **Role:** ADMIN; an ADMIN may remove only MEMBERs, an OWNER anyone.
- **Errors:** `BAD_REQUEST` "Use leave team to remove yourself", "A team needs at least one owner. ..."; `FORBIDDEN`; `NOT_FOUND`.
- **Rate limit:** `common`, `teamMutation:<userId>`.

### `changeMemberRole` (mutation)
- **Input:** `{ teamId, memberUserId, role }`. **Output:** `{ memberUserId, role }`.
- **Role:** ADMIN; an ADMIN may change MEMBERs and assign up to ADMIN, only an OWNER may assign OWNER or change an ADMIN or OWNER. Changing your own role is allowed within those limits. Setting the current role is a no-op.
- **Errors:** `FORBIDDEN`, `NOT_FOUND`, `BAD_REQUEST` when it would leave the team without an owner.
- **Rate limit:** `common`, `teamMutation:<userId>`.

### `leave` (mutation)
- **Input:** `{ teamId }`. **Output:** `{ teamId }`.
- **Role:** MEMBER. **Errors:** `NOT_FOUND`; `BAD_REQUEST` when the caller is the last owner. **Rate limit:** `common`, `teamMutation:<userId>`.
