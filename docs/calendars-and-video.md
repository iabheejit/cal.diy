# Set up Google, Zoho and Zoom

For administrators. You create one app at each provider. After that, each person connects their own account under **Settings → Apps → App store**, and finds it again under **Installed apps**.

In every address below, replace `https://cal.example.com` with your `NEXT_PUBLIC_WEBAPP_URL`. It must match exactly.

You enter the client ID and secret in REIN Cal under **Settings → Admin → Apps** (`/settings/admin/apps`). Google Calendar and Zoho Calendar are under **Calendar**, Google Meet and Zoom under **Conferencing**. The values are stored in your database, so protect the database and its backups. Never commit them to Git.

## Google Calendar and Google Meet

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project and enable the **Google Calendar API**.
2. Set up the OAuth consent screen. Choose **Internal** if everyone is in your Google Workspace, otherwise **External**.
3. Add these permissions:
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/calendar.readonly`
   - `https://www.googleapis.com/auth/userinfo.profile`
4. Create an **OAuth client ID** of type **Web application**, with this redirect address:
   ```
   https://cal.example.com/api/integrations/googlecalendar/callback
   ```
5. In REIN Cal's admin page, enter the client ID, the secret and that same redirect address for **Google Calendar**, and switch it on.
6. Do the same for **Google Meet**, with the same values.
7. If you chose **External**, publish the app. In testing mode, only listed test users can connect, and they must reconnect about every seven days. Google shows a warning, and limits the number of users, until it has verified the app.

## Zoho Calendar

1. In the [Zoho API console](https://api-console.zoho.com/), add a **Server-based Application** with this redirect address:
   ```
   https://cal.example.com/api/integrations/zohocalendar/callback
   ```
2. Under **Settings**, switch on **Multi-DC** so that people from every Zoho region can connect.
3. Enter the client ID and secret for **Zoho Calendar** in REIN Cal's admin page, and switch it on.

REIN Cal asks each person for access to their calendars, events, free/busy times and profile. Zoho Calendar can't create Google Meet links. The [user guide](user-guide.md#choose-where-the-meeting-happens) explains how to use both.

## Zoom

1. In the [Zoom App Marketplace](https://marketplace.zoom.us/), create a **General App** that is **user-managed**.
2. Set this as the OAuth redirect address, and add it to the allow list:
   ```
   https://cal.example.com/api/integrations/zoomvideo/callback
   ```
3. Add these permissions: `meeting:write:meeting`, `meeting:read:meeting`, `meeting:update:meeting`, `meeting:delete:meeting` and `user:read:settings`.
4. Enter the client ID and secret for **Zoom** in REIN Cal's admin page, and switch it on.

Until Zoom has approved the app, only people in your own Zoom account can connect. Others can use a **Link meeting** with their own Zoom link.

## Encrypt saved connections

REIN Cal can encrypt each person's Google, Zoho and Zoom connection in the database. It is off until you add a key. The best time is before people connect their calendars. Follow the [encryption runbook](../.claude/docs/runbooks/credential-encryption.md) in order. If the key is lost, everyone has to reconnect.

## Problems

| What you see | Likely cause |
|---|---|
| `redirect_uri_mismatch` or a similar error | The redirect address at the provider differs, often `http` instead of `https` or a slash at the end |
| The app isn't in the app store | It isn't switched on in the admin page |
| Someone has no free times after connecting | A calendar can't be read. They should reconnect it or switch it off |
| Google users have to reconnect every week | The Google app is still in testing mode |
