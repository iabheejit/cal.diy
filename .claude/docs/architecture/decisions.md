# Architecture decisions

## ADR-001 (D1): Rate limiting runs in the server process

**Status:** accepted 2026-12-22 (milestone 5).

**Context.** `packages/lib/rateLimit.ts` declared limits but, without `UNKEY_ROOT_KEY`, `rateLimiter()` enforced nothing. Production has no Unkey account and runs one Railway instance. The owner asked for limits to be on, using no new service.

**Decision.**
- With `UNKEY_ROOT_KEY` unset, `rateLimiter()` enforces the limits in `RATE_LIMITS` in memory (`packages/lib/inProcessRateLimiter.ts`). With the key set, Unkey behaves as before.
- The counters live on `globalThis`, because Next bundles `pages/api` and `app` routes separately and each bundle would otherwise get its own store. Each kind of key (the text before `:`) has its own group of at most 5,000 entries, with at most 32 groups plus one shared, so flooding one form cannot evict the limits of another. A full group drops expired entries first and then the oldest.
- Per-IP keys use only `x-real-ip` (`getRateLimitClientIp`), not `cf-connecting-ip`, `true-client-ip` or `x-forwarded-for`, which a client can forge unless a proxy strips them. IPv6 addresses count per /64 network, because one client can pick a new address per request. A missing or malformed value skips the per-IP limit instead of sharing one bucket. Keys and logs hold hashes of IPs and emails.
- `sms` and `smsMonth` stay unenforced in process because their identifiers do not name a user or team, and exceeding them locks accounts.
- tRPC callers get `TOO_MANY_REQUESTS` (429); the booker shows a "try again" alert.
- The limiter is off when `NEXT_PUBLIC_IS_E2E=1`, since all E2E traffic comes from one address. Production must not set that variable.

**Consequences.** Counts reset on every deploy and are per instance, so a second replica would double the effective limit; moving to several replicas needs a shared store (Unkey or Redis). People behind one office address share 10 bookings per minute. Before enforcing in production, show that Railway overwrites a forged `x-real-ip` (open release gate).

## ADR-002 (D2): Invite responses are kept as they are

**Status:** accepted 2026-12-22.

**Context.** `inviteMember` answers differently for an email that has an account (`invited_existing_user`, or "already a member" and "already been invited") and one that does not (`invited_new_user`). A team admin can therefore learn whether an email is registered.

**Decision.** Keep the responses. Only ADMIN and OWNER can call it, it is limited to 10 per minute per user, and the different answers tell the admin what will happen (a pending invite or a signup link).

**Consequences.** Accepted risk: team admins can test whether an email has an account, at most 10 per minute each. Revisit if invites open to non-admins or the limit is raised.

## ADR-003: Public team booking design (M4, recorded in M5)

**Status:** accepted, shipped in v4.0.0 and v4.0.1.

- Public routes are `/team/[slug]` (logo, bio, event types, members unless the team is private or hides them) and `/team/[slug]/[type]` (the booker). They need no login.
- Team slugs are unique among root teams through a partial unique index created in a migration (`Team_slug_root_key`, `WHERE "parentId" IS NULL`), plus a service check. App path words are reserved so a team URL cannot shadow a route; `forms`, `routing`, `docs`, `pricing` and `legal` were added in M5 and are checked only when a team is created or renamed, so a team that already uses one stays public.
- The booker loads slots through tRPC `viewer.slots.getSchedule`. `useScheduleForEvent` must default `useApiV2` to `false`, because this fork does not deploy API v2; v4.0.1 fixed a default of `true` that left team pages without slots, and the M5 team E2E fails if that default comes back.
- Round robin assigns one free host, collective books every host. A team event with no qualified hosts is rejected rather than booked (fail closed).
- Slot requests are rate limited per IP under ADR-001.
