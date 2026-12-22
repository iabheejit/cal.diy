# Deployment

REIN Cal needs one web container, a PostgreSQL database, an SMTP mail account and a small scheduled job. The production site runs on Railway, so that route is described first.

## Railway

1. **Create a project** with a PostgreSQL database.
2. **Add a web service** from your copy of this repository. Railway uses the `Dockerfile` in the root. The build may use 6 GB for Node.js alone, so give it more than that, for example 8 GB.
3. **Set the variables** listed below.
4. **Set the health check path** to `/api/health`, so a release that doesn't start never replaces a working one. This address only shows that the app is running. It doesn't check the database.
5. **Add your domain** to the service, then set `NEXT_PUBLIC_WEBAPP_URL` to it.
6. **Deploy.** The container applies database changes and then starts. If a database change fails, it doesn't start.
7. **Create the first administrator** at `/auth/setup`. Do this right away, because the page is open until the first account exists. The password needs at least 15 characters. Then turn on two-factor authentication and sign in again: the admin pages stay closed without it.
8. **Close sign-up** with `NEXT_PUBLIC_DISABLE_SIGNUP=true` if only invited people should join, then deploy again.
9. **Add the scheduled jobs** with the [background jobs runbook](../.claude/docs/runbooks/background-jobs.md). Without them, organizers get no reminder about bookings waiting for approval, meeting started and ended webhooks are not sent, and travel time zones are not applied.
10. **Turn on database backups** in Railway, and try restoring one into a separate database.
11. **Connect calendars and video** with [this guide](calendars-and-video.md).

Every push to the connected branch deploys.

## Variables

[`.env.example`](../.env.example) lists most variables. `DATABASE_HOST` is not in it, so add that one yourself. These are the ones that matter most.

### Required

| Variable | Value |
|---|---|
| `DATABASE_URL` | PostgreSQL address |
| `DATABASE_DIRECT_URL` | The same address, or the direct one if you use a connection pooler |
| `DATABASE_HOST` | Database host and port, for example `db.example.com:5432`. The container waits for it at start |
| `NEXT_PUBLIC_WEBAPP_URL` | Public address, for example `https://cal.example.com` |
| `NEXTAUTH_URL` | The same public address |
| `NEXTAUTH_SECRET` | `openssl rand -base64 32` |
| `CALENDSO_ENCRYPTION_KEY` | `openssl rand -base64 24`. Keep a safe copy, and don't change it later |
| `CRON_API_KEY` | `openssl rand -hex 32`. The value in `.env.example` is public, so never use it |
| `EMAIL_FROM`, `EMAIL_FROM_NAME` | Sender address and name |
| `EMAIL_SERVER_HOST`, `EMAIL_SERVER_PORT`, `EMAIL_SERVER_USER`, `EMAIL_SERVER_PASSWORD` | SMTP settings. Team invites fail without them |

Set up SPF, DKIM and DMARC for the sender domain, or invites may land in spam.

### Optional

| Variable | Effect |
|---|---|
| `NEXT_PUBLIC_APP_NAME` ¹ | Name shown in the app and in emails |
| `NEXT_PUBLIC_SUPPORT_MAIL_ADDRESS` ¹ | Support address shown to users |
| `NEXT_PUBLIC_DISABLE_SIGNUP` ¹ | `true` means that only invited people can create an account |
| `NEXT_PUBLIC_WEBSITE_TERMS_URL`, `NEXT_PUBLIC_WEBSITE_PRIVACY_POLICY_URL` ¹ | Links to your terms and privacy policy. Set both |
| `UNKEY_ROOT_KEY` | Shares rate limits between several web containers |
| `CSP_POLICY` | `non-strict` adds a Content Security Policy to the sign-in page only. Don't use `strict`: the app won't build or start |
| `CALCOM_KEYRING_CREDENTIALS_*` | Encrypts saved connections. Read the [runbook](../.claude/docs/runbooks/credential-encryption.md) first |

¹ Used while the image is built, so a change needs a new build, not only a restart.

The `/privacy` and `/terms` pages in this repository were written for Vruksh Ecosystem Foundation, which runs REIN Cal. They name that organisation and its service providers. Replace their text before you use them for your own site.

**Never set `NEXT_PUBLIC_IS_E2E` in production.** It turns off rate limits and captcha checks.

### Proxies and rate limits

Limits per visitor read only the `x-real-ip` header. Your proxy must set it and overwrite any value a visitor sends. Without the header, these limits are skipped. Unless you set `UNKEY_ROOT_KEY`, counts are kept in memory, so they start again after a restart and are separate for each container.

## Docker Compose

This route comes from Cal.diy and isn't tested as part of this fork. The published Cal.diy image doesn't have this fork's features, so **build the image yourself** and don't run `docker compose pull`.

1. Copy `.env.example` to `.env` and set the required variables. For the included database, also add:
   ```env
   POSTGRES_USER=unicorn_user
   POSTGRES_PASSWORD=magical_password
   POSTGRES_DB=calendso
   DATABASE_HOST=database:5432
   DATABASE_URL=postgresql://unicorn_user:magical_password@database:5432/calendso
   DATABASE_DIRECT_URL=postgresql://unicorn_user:magical_password@database:5432/calendso
   ```
   Those are the sample values from `docker-compose.yml`. Change them in both places for real use.
   To use your own name, support address or closed sign-up, also add `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_SUPPORT_MAIL_ADDRESS` and `NEXT_PUBLIC_DISABLE_SIGNUP` to `args` under `calcom` in `docker-compose.yml`, for example `NEXT_PUBLIC_APP_NAME: ${NEXT_PUBLIC_APP_NAME}`. Otherwise pages in the browser keep the defaults.
2. Build and start:
   ```sh
   docker compose build calcom
   docker compose up -d database calcom
   ```
3. Open `/auth/setup` and create the administrator.

The scheduled jobs are not part of this file. Run the container in `apps/cron` every five minutes, with `CRON_API_KEY` and `CRON_TARGET_URL` set. The target must be an `https` address.

If sign-in fails with `CLIENT_FETCH_ERROR`, the container can't reach its own public address. Make that address reachable from inside the container, for example by running the reverse proxy in the same Docker network. Don't set `NEXTAUTH_URL` to `localhost`: that breaks Google and Microsoft sign-in and emailed sign-in links.

## Update

1. Read the [changelog](../.claude/docs/changelog.md) for new variables and limits.
2. Back up the database.
3. Deploy the new version, then check `/api/health`, sign in and make a test booking.

## Roll back

On Railway, open the web service's **Deployments** and choose **Rollback** on the last good one. That also brings back the variables of that time, and it doesn't undo database changes. The button is only there for a limited time (72 hours on Hobby, 120 hours on Pro). After that, revert the change on the connected branch and let Railway build it.

**If saved connections are encrypted,** follow the rollback section of the [encryption runbook](../.claude/docs/runbooks/credential-encryption.md) first. Older versions can't read them.
