# REIN Cal

Scheduling for teams, on your own server. REIN Cal is an independent fork of [Cal.diy](https://github.com/calcom/cal.diy), the open source edition of Cal.com, with team scheduling built back in.

It runs in production at [cal.reinglobal.org](https://cal.reinglobal.org). See the [changelog](.claude/docs/changelog.md) for what each release added.

[![License: MIT](https://img.shields.io/badge/license-MIT-purple)](LICENSE)

## What it does

- **Booking pages:** share a link, and guests pick a time that is really free.
- **Teams:** invite people by email, give them roles, and publish a team page at `/team/<name>`.
- **Team events:** *Round robin* gives each booking to one free host. *Collective* books every host together.
- **Calendars:** Google Calendar and Zoho Calendar, connected by each person with their own account. If a calendar can't be read, its owner shows no free times, which prevents double bookings.
- **Meeting links:** Google Meet, Zoom, or your own fixed link. On your own server, Google, Zoho and Zoom each need an app that you create at the provider.
- **Private if you want it:** you can close public sign-up, use your own name and support address, and encrypt saved Google, Zoho and Zoom connections.
- **Background jobs:** approval reminders, meeting webhooks and travel time zones.

## Documentation

| Guide | For |
|---|---|
| [User guide](docs/user-guide.md) | Anyone who takes bookings or runs a team |
| [Deployment](docs/deployment.md) | Installing, configuring, updating and backing up |
| [Calendars and video](docs/calendars-and-video.md) | Setting up Google, Zoho and Zoom as an administrator |
| [Other integrations](docs/other-integrations.md) | Microsoft, HubSpot, Webex and other apps inherited from Cal.diy |
| [Development](docs/development.md) | Running, testing and changing the code |

**Runbooks:** [background jobs](.claude/docs/runbooks/background-jobs.md) · [encrypting saved connections](.claude/docs/runbooks/credential-encryption.md)

**Reference:** [teams API](.claude/docs/api/teams.md) · [rate limits](.claude/docs/api/rate-limits.md) · [architecture decisions](.claude/docs/architecture/decisions.md)

## Quick start

You need Git, Docker, Node.js 22 and Yarn 4 (`corepack enable` provides it).

```sh
git clone https://github.com/iabheejit/cal.diy.git
cd cal.diy
cp .env.example .env
```

In `.env`, set `NEXTAUTH_SECRET` to the output of `openssl rand -base64 32`, and `CALENDSO_ENCRYPTION_KEY` to the output of `openssl rand -base64 24`. Then:

```sh
yarn
yarn dx
```

This starts a local database with test accounts, a local mail catcher and the app. When it is ready, open [http://localhost:3000](http://localhost:3000) and sign in with `pro@example.com` and the password `pro`. More in [Development](docs/development.md).

To run it for real, follow [Deployment](docs/deployment.md).

## How it differs from Cal.diy

| | Cal.diy | This fork |
|---|---|---|
| Teams, team events and team pages | Removed | Rebuilt from scratch as open source |
| Rate limits without an outside service | Not enforced | Built in |
| Unreadable Google or Zoho calendar | Could count as free in some cases | Never counts as free |
| Saved Google, Zoho and Zoom connections | Not encrypted | Can be encrypted |
| Scheduled jobs outside Vercel | Set up yourself | Included for Railway |

The team features are new code. Nothing was copied from Cal.com's commercial code. This fork does not follow Cal.diy's later releases.

**Not included:** organisations and sub-teams, managed event types, single sign-on, billing and a public REST API. The `apps/api/v2` folder is inherited, not run here, and can't read encrypted connections.

## Built with

[Next.js](https://nextjs.org/), [React](https://react.dev/), [tRPC](https://trpc.io/), [Prisma](https://www.prisma.io/), [PostgreSQL](https://www.postgresql.org/) and [Tailwind CSS](https://tailwindcss.com/).

## Contributing and security

- See [CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request.
- Report security problems privately, as described in [SECURITY.md](SECURITY.md). Please don't open a public issue for them.

## License

[MIT](LICENSE). The original work is copyright Cal.com, Inc. This project is not affiliated with or endorsed by Cal.com, Inc.
