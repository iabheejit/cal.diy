# Development

## Run it locally

You need Git, Docker, Node.js 22 and Yarn 4 (`corepack enable` provides it). Follow the [quick start](../README.md#quick-start). `yarn dx` starts PostgreSQL on port 5450, fills it with test data and starts the app.

| Email | Password | Account |
|---|---|---|
| `free@example.com` | `free` | Regular user |
| `pro@example.com` | `pro` | Regular user |
| `admin@example.com` | `ADMINadmin2022!` | Administrator |

These accounts are for local use only. Later, `yarn dev` starts the app without setting up the database again.

`yarn dx` also starts a local mail catcher. Open [http://localhost:8025](http://localhost:8025) to read the emails the app sends. If it isn't running later, start it with:

```sh
yarn workspace @calcom/emails dx
```

**Windows:** clone with `git clone -c core.symlinks=true`, and replace the `packages/prisma/.env` link with a copy of `.env`.

**Out of memory:** run `export NODE_OPTIONS="--max-old-space-size=16384"` first.

## Find your way around

```
apps/web/               The app: pages, UI and the booking API
apps/cron/              Script that runs the scheduled jobs
packages/features/      Features, such as teams, bookings and credentials
packages/trpc/          API used by the app itself
packages/app-store/     Calendar, video and other integrations
packages/prisma/        Database schema and migrations
packages/emails/        Email templates
packages/i18n/          Texts and translations
packages/lib/           Shared helpers
```

Dependencies should go one way: `lib` → `app-store` → `features` → `trpc` → `web`, where each package uses only those before it. Some existing code, mostly in `app-store`, breaks this rule. Don't add more. The coding rules are in [`agents/rules`](../agents/rules), and decisions are recorded [here](../.claude/docs/architecture/decisions.md).

## Check your change

```sh
yarn prisma generate                               # after a schema change
yarn workspace @calcom/trpc run build
yarn workspace @calcom/web exec tsc --noEmit       # types
yarn test                                          # unit tests
TZ=UTC yarn vitest run path/to/file.test.ts        # one file
yarn biome check <changed files>                   # format and lint
```

Database tests end in `.integration-test.ts`. Run them with `VITEST_MODE=integration TZ=UTC yarn vitest run <file>` against a throwaway database. The browser test for teams has its own [runbook](../.claude/docs/runbooks/teams-e2e.md).

`packages/features` has type errors inherited from Cal.diy, so a full `yarn type-check:ci` fails. Don't add new ones.

## Pull requests

Every pull request to `main` runs **Fork checks**: unit tests, web types and credential encryption. **Validate PRs** checks that the title follows the format in [CONTRIBUTING.md](../CONTRIBUTING.md). Most other workflows are inherited and need accounts this fork doesn't have, so ignore their failures.

Merging to `main` deploys the production site.
