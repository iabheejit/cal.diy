# Milestone 6: Honest recurring bookings and invites

**Status:** DRAFT, waiting for the owner's confirmation. Not reviewed by Vikram yet.

## Objective
Stop the app from saying something worked when it did not:
1. A recurring booking is confirmed only if every date in it is free.
2. "Invite sent" is shown only if the mail server accepted the email.

## Today (read in the code 2026-12-22)
- `RecurringBookingService` sets `numSlotsToCheckForAvailability = 1`, so `RegularBookingService` checks the first date and books the rest unchecked, including over busy times.
- Booking and duration limits run per date inside the booking loop. When a later date breaks one, the earlier dates are already booked, with calendar events created, and the visitor sees an error.
- A round-robin host is chosen on the first date's availability and then booked for the whole series.
- `BaseEmail.sendEmail` catches the mail server's error, logs it and resolves. `TeamService.sendInviteOrRollback` already undoes the invite when sending fails, but it never hears about the failure.
- With the `emails` kill switch on, sending is skipped and the invite still reports success.

## Owner decisions needed
- **D1 One date in a series is busy.** (a) Refuse the whole series and name the busy dates, so the visitor picks another time *(recommended)*. (b) Book the free dates and list the skipped ones.
- **D2 An invite email is refused.** (a) Undo the invite and show an error; the admin fixes the address or tries again *(recommended, the rollback exists)*. (b) Keep the invite for people who already have an account, since the banner still shows it, and say that the email failed.

The criteria below assume D1(a) and D2(a).

## Acceptance Criteria
1. **Every date checked first.** A series with a busy date in any position is refused with 409 before anything is written: no `Booking` row, calendar event or email. Tests put the busy date first, in the middle and last, for personal, collective and round-robin events.
2. **Round robin.** The chosen host is free on every date. If the first pick is not, another free host is tried. If nobody is free for all of them, the series is refused.
3. **Limits checked first.** Booking limits, duration limits and the booking window are checked for all dates before the first write, counting the dates of the series itself (three dates in one week against a limit of two per week is refused). Two overlapping dates in one request are refused.
4. **Clear message.** The booking page lists the unavailable dates in the visitor's time zone and language. The response holds dates only, never whose calendar is busy or why.
5. **Rescheduling.** Dates that belong to the bookings being moved do not count as conflicts with themselves. Rescheduling one booking of a series behaves as today.
6. **Seats.** A later date that already has a seated booking with free seats is accepted; a full one is refused.
7. **Speed.** Calendar lookups for a series run with bounded concurrency. The time for the longest series the editor allows is measured with a mocked 500 ms calendar and recorded here; target under 10 seconds.
8. **Refused invite.** When the mail server refuses the message, cannot be reached, or emails are switched off, the admin sees a translated error, no success message appears, the typed address stays in the form, and no pending invite or token remains. Inviting the same address again then works.
9. **No surprises for other emails.** Failure reporting is opt-in and used by team invites only. A test shows that a booking confirmation still succeeds when its email fails.
10. **No hanging.** An unreachable mail server gives the invite error within 30 seconds.
11. **Regression.** Single bookings, series where every date is free, and API v2 response shapes are unchanged. Unit suite, web types, `next build` and both browser tests pass, and "Fork unit tests" and "Fork web types" are green on the PR.
12. **Release.** Deployed, and smoke-tested on production: a series over a busy date is refused with nothing booked, a free series is booked, and an invite is received at a real address supplied by the owner.

## Security Considerations
- Listing busy dates reveals no more than the public slots endpoint does. The recurring booking endpoint keeps its rate limit.
- Checking more dates makes one request more expensive. The v5.0.0 cap on series length bounds it.
- Mail server errors are logged without the invite link or token, and the admin sees a generic message.

## Out of Scope
- Two visitors booking the same time at the same moment. The gap between check and write exists for single bookings too.
- Bounces after the mail server has accepted a message. The app cannot see those; "sent" will mean accepted for delivery.
- Greying out dates in the booking calendar when a later occurrence is busy.
- A retry queue for email.
- Rest of the M5 carry list: `sharp` upgrade, Biome `noProcessGlobal`, API v2 slots wiring, limiter off switch.

## PR split
- **PR1 invites:** AC 8, 9, 10. Small and independent.
- **PR2 series check on the server:** AC 1, 2, 3, 5, 6, 7.
- **PR3 message on the booking page:** AC 4. Follows PR2.

## Dependencies
v5.0.0 live. No migration, no new package and no new environment variable expected. The smoke test in AC 12 needs one real address from the owner.

## Risks
- **Bookings that go through today will be refused.** That is the point, but owners with long series will notice. State it in the changelog.
- `RegularBookingService` is the most used code path. The series check goes into its own module, called once before the loop, instead of adding branches there.
- To verify in PR2: the round-robin branch does not add the first booking to the returned list. Establish whether callers rely on that before touching it.
