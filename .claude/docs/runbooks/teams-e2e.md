# Runbook: run the teams E2E locally

Covers `apps/web/playwright/teams.e2e.ts` (the full team journey) and `apps/web/playwright/event-type-status.e2e.ts` (404 status of the event type editor). Both run in the `@calcom/web` Playwright project against a local production build and a throwaway Postgres. Never point them at a shared or production database: the fixtures create and delete users and teams.

What the journey does, through the UI and without request mocking: owner creates a team, sees an error when the mail server refuses an invite, invites an existing user, that user sees the invite banner and accepts it from `/teams`, owner creates a round-robin event with both as hosts, a signed-out visitor books it at `/team/<slug>/<event>`. It asserts the success page, that slots came from `/api/trpc/`, and one `Booking` row whose organizer is a host.

## 1. Database

Postgres 16 on a port nothing else uses (5455 below), an empty database `calendso`:

```bash
createdb -h 127.0.0.1 -p 5455 -U postgres calendso
```

## 2. Environment

Create the secrets **once**. A file that ran `openssl` itself would give every shell different ones.

```bash
{
  echo "export NEXTAUTH_SECRET=$(openssl rand -base64 32)"
  echo "export CALENDSO_ENCRYPTION_KEY=$(openssl rand -base64 24)"
} > ~/e2e.env
```

Append the block below to the same file, outside the repo, and `source ~/e2e.env` in every shell. Do not reuse production values.

```bash
export DATABASE_URL=postgresql://postgres@127.0.0.1:5455/calendso
export DATABASE_DIRECT_URL=$DATABASE_URL
export NEXTAUTH_URL=http://localhost:3000
export NEXT_PUBLIC_WEBAPP_URL=http://localhost:3000
export NEXT_PUBLIC_WEBSITE_URL=http://localhost:3000
export NEXT_PUBLIC_LICENSE_CONSENT=agree
export CALCOM_TELEMETRY_DISABLED=1
export NEXT_TELEMETRY_DISABLED=1
export EMAIL_FROM=sender@example.invalid
export EMAIL_SERVER_HOST=localhost
export EMAIL_SERVER_PORT=1025
export NEXT_PUBLIC_IS_E2E=1
export NODE_OPTIONS=--max-old-space-size=6144
```

`NEXT_PUBLIC_IS_E2E=1` is needed at **build** time and at run time. It switches the in-process rate limiter off, because every E2E request comes from one address. Never set it in production. Build and run must use the same `NEXTAUTH_SECRET` and `CALENDSO_ENCRYPTION_KEY`.

No mail server is needed: `teams.e2e.ts` starts its own on `EMAIL_SERVER_HOST`:`EMAIL_SERVER_PORT` (`playwright/lib/smtpSink.ts`), so nothing else may listen there and the app must use the same two values. Leave `EMAIL_SERVER` and `RESEND_API_KEY` unset, they take precedence. `yarn db-seed` is not needed either, the fixtures create what each test uses.

## 3. Migrate, generate, build

```bash
yarn install
yarn prisma generate
yarn workspace @calcom/prisma db-deploy
yarn workspace @calcom/trpc run build
cd apps/web && npx next build        # about 3 to 4 minutes, needs 6 GB of memory
```

Rebuild after **any** source change in `apps/web` or `packages`: the test runs against the build, not the source.

## 4. Start the app

```bash
cd apps/web
yarn workspace @calcom/web copy-app-store-static
npx next start -p 3000 &
echo $!    # note the pid; stop only this process afterwards
```

Playwright's config can start the server itself, but it hides the server log. Starting it yourself leaves port 3000 taken, and `reuseExistingServer` picks it up.

## 5. Browser

Playwright 1.57 wants the Chromium build it was released with. If `yarn playwright install` is not possible, point it at another Chromium:

```bash
export PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/chrome
```

Unset, the bundled browser is used.

## 6. Run

From the repository root:

```bash
PLAYWRIGHT_HEADLESS=1 TZ=UTC yarn e2e --workers=1 --trace off apps/web/playwright/teams.e2e.ts
PLAYWRIGHT_HEADLESS=1 TZ=UTC yarn e2e --workers=1 --trace off apps/web/playwright/event-type-status.e2e.ts
```

Expected: `1 passed` for each. The journey takes about 15 seconds on a warm build. Optional: set `E2E_SCREENSHOT_DIR=/some/dir` to save the invite banner at 375 px wide in light and dark mode (`invite-banner-375-light.png`, `invite-banner-375-dark.png`).

## 7. Prove the test still catches the v4.0.1 bug

1. In `apps/web/modules/schedules/hooks/useEvent.ts` change the default `useApiV2 = false` to `useApiV2 = true`.
2. Rebuild (step 3, the last command), restart the app, run `teams.e2e.ts`. It must fail at the signed-out booking: the slots request goes to `/api/v2/slots`, which this fork does not deploy.
3. Restore the default, rebuild, restart, run again. It must pass.

## 8. Logo rollback test on Postgres

`yarn test` skips `*.integration-test.ts`. This one proves that a failed team update keeps the old logo. It needs steps 1 to 3 (no build) and only the database:

```bash
VITEST_MODE=integration TZ=UTC yarn vitest run packages/features/teams/repositories/TeamLogoRepository.integration-test.ts
```

Expected: `2 passed`.

## 9. Clean up

- Stop the server by the pid noted in step 4: `kill <pid>`, then check that no `next-server` you started is left.
- The tests delete their own users, team, event type and booking. If a run was killed half way, leftovers are users with e2e-style generated usernames and teams named `E2E Team <random>`; drop the throwaway database instead of cleaning by hand.
- `test-results/` is created in the repository root and is ignored by git.

## Why the status test exists

`event-type-status.e2e.ts` expects 404 for another user's event type and for a missing id. Adding a `loading.tsx` to `apps/web/app/(use-page-wrapper)/event-types/[type]/` breaks it: Next then sends 200 with the skeleton before `notFound()` runs.
