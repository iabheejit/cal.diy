# Milestone 6: Honest team invites

**Status:** Owner go 2026-12-22 ("build M6 end to end"). Scope cut the same day: "I don't need recurring option now."

## Objective
"Invite sent" is shown only if the mail server accepted the email.

## Today (read in the code 2026-12-22)
- `BaseEmail.sendEmail` catches the mail server's error, logs it and resolves. `TeamService.sendInviteOrRollback` already undoes the invite when sending fails, but it never hears about the failure.
- With the `emails` kill switch on, sending is skipped and the invite still reports success.
- A re-invite deletes the old signup token before the new email is sent.

## Decision
When an invite email is refused, undo the invite and show an error. This is the recommended option; the owner asked for the build without choosing.

## Acceptance Criteria
1. **Refused invite.** When the mail server refuses the message, cannot be reached, or emails are switched off, the admin sees a translated error, no success message appears, the typed address stays in the form, and no new pending invite or token remains. Inviting the same address again then works.
2. **Earlier invite survives.** If a re-invite is refused, the link sent earlier still works.
3. **Other emails unchanged.** Failure reporting is opt-in and used by team invites only. A test shows that another email type still resolves when sending fails.
4. **No hanging.** An unreachable or silent mail server gives the error within 30 seconds.
5. **Nothing leaks.** The browser gets a stable code without mail server detail. Invite links and tokens are never logged.
6. **Release.** Unit suite, web types, `next build` and the teams browser test pass, both fork checks are green on the PR, and it is deployed. The owner confirms that an invite arrives at a real address.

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
v5.0.0 live. No migration, new package or environment variable.
