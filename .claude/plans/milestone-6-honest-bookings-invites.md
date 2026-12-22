# Milestone 6: Honest team invites

**Status:** Owner go 2026-12-22 ("build M6 end to end"). Scope cut the same day: "I don't need recurring option now."

## Objective
"Invite sent" is shown only if the mail server accepted the email.

## Why it matters
Teams is the feature this fork adds. An admin who sees "Invite sent" for an email that never left waits for a colleague who was never asked.

## Today (read in the code 2026-12-22)
- `BaseEmail.sendEmail` catches the mail server's error, logs it and resolves. `TeamService.sendInviteOrRollback` already undoes the invite when sending fails, but it never hears about the failure.
- With the `emails` kill switch on, sending is skipped and the invite still reports success. The same happens for `@sms.cal.com` addresses.
- A re-invite deletes the old signup token before the new email is sent, and the rollback deletes every token for that address and team.
- Passing the raw error up would leak it. `errorConversionMiddleware` only converts `ErrorWithCode`, so a mail error reaches the browser with the server's own text, and `InviteMemberForm` prints `error.message` untranslated.
- Nodemailer's default limits are 2 minutes to connect, 30 seconds for the greeting and 10 minutes of silence. The transport can be an object, a URL string (`EMAIL_SERVER`) or local sendmail. Timeout fields placed next to a `url` are ignored by `createTransport`.

## Decision
When an invite email is refused, undo the invite and show an error. This is the recommended option; the owner asked for the build without choosing.

Consequence: while email is down, nobody can be invited, including people who already have an account and today could accept from their Teams page without the email.

## Acceptance Criteria
1. **Refused invite.** When the mail server refuses the message, cannot be reached, or sending is skipped (`emails` kill switch, `@sms.cal.com` address), `inviteMember` rejects. The form shows a translated error, shows no success toast and keeps the typed address. The membership or token created by this attempt is gone. Inviting the same address again then works.
2. **Earlier invite survives.** If a re-invite of someone without an account is refused, the earlier token row is still there with the same token and expiry. If the re-invite is accepted, only the newest token remains. If removing the older token fails after the email was accepted, the invite still reports success and the failure is logged.
3. **Accepted meanwhile.** If an existing user accepts the invite in the app while the email is still being sent and the email is then refused, their accepted membership stays.
4. **Other emails unchanged.** Failure reporting is opt-in and used by team invites only. A test shows that another email type still resolves when sending fails and when the kill switch is on.
5. **No hanging.** With a mail server that never connects, or connects and stays silent, sending rejects within 25 seconds, for both the object and the URL string form of the transport.
6. **Nothing leaks.** The browser gets the message `team_invite_email_failed` and no mail server text. On a failed invite the logs hold only the mail error's code and SMTP response code, not the error object, its message, the join link or the token.

## Release (after the audits)
- Full unit suite, web types (0 errors), `next build` and the teams browser test pass locally; "Fork unit tests" and "Fork web types" are green on the PR.
- Deployed to production, and the owner confirms that an invite arrives at a real address.

## Build notes
- **Email layer.** Add an opt-in to `BaseEmail` that `TeamInviteEmail` turns on; the default path keeps its behaviour. `INTEGRATION_TEST_MODE` must still resolve for invites. `sendTeamInviteEmail` already passes a rejection on.
- **Error mapping.** `EmailTeamInviteNotifier` turns every failure into `ErrorWithCode.Factory.InternalServerError("team_invite_email_failed")` without attaching the original error. `TeamService` keeps rethrowing what it gets, so its two "SMTP down" rollback tests stay as they are.
- **Time limit.** Use one overall deadline around the send, because the separate nodemailer limits add up. Also set shorter nodemailer limits (as fields for an object, as query parameters for a URL) so an abandoned connection closes.
- **Tokens.** Create the new token, send, then delete tokens for that address and team with an `id` lower than the new one. Deleting "all except mine" would let two simultaneous invites delete each other's link. Roll back by the new row's `id`, so a database error cannot carry the token into the log.
- **Membership rollback.** Delete only while `accepted` is false, and keep the host row cleanup that `deleteByUserIdAndTeamId` does today.
- **Form.** Render `t(invite.error.message)`, as `NewTeamDialog` does, and add the key to `common.json`.

## Test Specs
| Criterion | Test |
|---|---|
| 1, 4, 5, 6 | New unit test for `BaseEmail` / `TeamInviteEmail`: accepted, refused, kill switch, `@sms.cal.com`, integration test mode, silent server (local `node:net` server or fake timers), object and URL transport, a non-invite email that still resolves, and console output without link, token or server text |
| 1, 6 | New `EmailTeamInviteNotifier.test.ts`: any failure becomes the stable code with no original error attached |
| 1, 2, 3 | `TeamService.test.ts`: refused then retried for new and existing users, refused re-invite keeps the old token, accepted re-invite leaves one token, failed cleanup still succeeds, accept during send, two overlapping re-invites leave a working newest link |
| 2, 3 | Repository tests for the new token and membership deletes (where clauses) |
| 1 | `InviteMemberForm.test.tsx`: translated error with `role="alert"`, address kept, no toast; an existing message such as "already a member" still shows unchanged |
| Release | `teams.e2e.ts` expects "Invite sent" and so now needs a mail server that accepts. Run the app with `EMAIL_SERVER_HOST`/`EMAIL_SERVER_PORT` pointing at a local SMTP sink (`node:net`, no new package). Do not remove the assertion |

## Design Considerations
- The error stays inline under the form, where invite errors show today, and is announced by `role="alert"`.
- The text says the invite was not sent and to try again, for example "We couldn't send the invite to this address. Nothing was saved, so you can try again."
- The button keeps its loading state while sending, which can now last up to the time limit.

## Security Considerations
- A mail server's refusal can quote the message, including the join link, so its text counts as sensitive.
- The permission checks and the `teamInvite` rate limit run before sending and do not change.

## Known limits
- If the mail server accepts the message after the deadline, the person can receive an email whose link no longer works. Inviting again fixes it.
- With local sendmail, "accepted" means that sendmail took the message.

## Deferred: recurring bookings
Not needed now (owner, 2026-12-22). Two known gaps stay as they are:
- Only the first date of a series is checked for availability.
- When a later date breaks a booking limit, the earlier dates are already booked.

The full draft for this work is in git history, commit 06d1e56, in this file.

## Out of Scope
- Bounces after the mail server has accepted a message; the app cannot see them.
- A retry queue for email.
- Rest of the M5 carry list.

## Dependencies
v5.0.0 live, with working mail settings in production. No migration, new package or environment variable.
