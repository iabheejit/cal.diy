# Rate-limited call sites

Since v5.0.0 these are enforced in process when `UNKEY_ROOT_KEY` is unset (before that they did nothing without the key). The design is in [ADR-001](../architecture/decisions.md). Going over answers HTTP 429, except sign-in, which returns the `rate-limit-exceeded` error code to the login page.

`core` is 10 per 60 s, `common` is 200 per 60 s. "IP" is the hashed `x-real-ip` address (IPv6 per /64). Without a usable address the per-IP check is skipped unless a fallback is listed. Emails are hashed.

## Routes and sign-in

| Call site | Key | Limit |
|---|---|---|
| Sign-in | `loginIp:<IP>` | common |
| Sign-in | `login:<email>:<IP>`, or `login:<email>` without an IP | core |
| `/api/auth/signup` | `api:signup:<IP>` | core |
| `/api/auth/forgot-password` | `forgotPassword:<IP>`, falls back to the email | core |
| `/api/auth/reset-password` | `api:reset-password:<IP>` | core |
| `/api/auth/two-factor/totp/{setup,enable,disable}` | `api:totp-{setup,enable,disable}:<userId>` | core |
| `/api/cancel` | `api:cancel-user:<userId>`, or `api:cancel-ip:<IP>` when signed out | core |
| `/api/book/event` | `createBooking:<IP>` | core |
| `/api/book/recurring-event` | `createRecurringBooking:<IP>` | core |

## tRPC

| Procedure | Key | Limit |
|---|---|---|
| `slots.getSchedule` | `slots:getSchedule:<IP>` | common |
| `slots.reserveSlot` | `slots:reserveSlot:<IP>` | common |
| `teams.create` | `teamCreate:<userId>` | core |
| `teams.inviteMember` | `teamInvite:<userId>` | core |
| every other `teams` mutation | `teamMutation:<userId>` (one shared count) | common |
| `eventTypes.getByViewer` | `eventTypes:getByViewer:<userId>` | common |
| `eventTypes.getUserEventGroups` | `eventTypes:getUserProfiles:<userId>` | common |
| `eventTypes.getEventTypesFromGroup` | `eventTypes:getEventTypesFromGroup:<userId>` | common |
| `eventTypes.getActiveOnOptions` | `eventTypes:getActiveOnOptions.handler:<userId>` | common |
| `eventTypes.list` | `eventTypes:list:<userId>` | common |
| `auth.resendVerifyEmail` | `resendVerifyEmail:<userId>` | core |
| `auth.sendVerifyEmailCode` | `sendVerifyEmailCode:<IP>`, falls back to the email | core |
| `loggedInViewer.addSecondaryEmail` | `addSecondaryEmail:<userId>` | core |

## Shared functions

| Function | Key | Limit |
|---|---|---|
| `verifyCodeUnAuthenticated` (code dialog and booking) | `emailVerifyCodeIp:<IP>`, only when the caller passes the request | common |
| `verifyCodeUnAuthenticated` | `emailVerifyCode:<email>` | core |
| `sendEmailVerification` | `sendEmailVerification:<email>` | core |
| `sendChangeOfEmailVerification` | `<email>`, no prefix | core |

## Not enforced in process

`packages/sms/sms-manager.ts` uses `handleSendingSMS:org-user-<userId>` or `handleSendingSMS:user-<phone hash>` with type `sms` (50 per 5 min). The `sms` and `smsMonth` types only run with Unkey.
