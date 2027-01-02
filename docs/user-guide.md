# User guide

For people who take bookings with REIN Cal. In the links below, replace `cal.example.com` with your own address.

## Find your way around

The menu has **Events** (your event types), **Bookings**, **Availability**, **Teams**, **Connections** and **Settings**. Apps are under **Settings → Apps**. To see your public page or copy its link, open the menu under your name. Only instance administrators see the **Developer** settings menu; anyone else can find **Webhooks** and **API keys** through search (the magnifying glass, or Ctrl/⌘ + K).

## Get started

1. **Create your account.** If sign-up is closed, ask a team admin for an invite. Check your spam folder if it doesn't arrive.
2. **Set your hours** under **Availability**, and check your time zone.
3. **Connect your calendar** (below), so you're never booked when you're busy.
4. **Create an event type** under **Events**, then share its link.

## Connect your calendar

Open **Connections**, or go to `https://cal.example.com/connections`. Connect Google Calendar or Zoho Calendar with your own account, then check two settings:

- **Check these for busy times:** every calendar whose events should block your free times. Tick all the calendars you use.
- **Save bookings here:** the one calendar where new bookings are added.

If a calendar says **Needs attention**, follow the steps next to it. Until it's fixed, guests may see no free times.

Connecting Google Calendar also installs Google Meet, if your administrator has switched it on.

## Choose where the meeting happens

Open the event type, and set **Location** on the first tab.

| Location | What you need |
|---|---|
| Google Meet | Google Calendar connected **and** chosen under **Save bookings here** |
| Link meeting | Your own fixed link, for example a personal Zoom room |
| In person or phone | An address or a number |
| Zoom | Your administrator has set up Zoom, and you have connected your account |

**Using Zoho with Google Meet:** Meet links come from Google Calendar. Connect both calendars, choose Google under **Save bookings here**, and tick your Zoho calendar under **Check these for busy times**. Bookings are then saved in Google, not in Zoho.

## Work as a team

1. Open **Teams → New team**. You become its owner.
2. Go to the team's **Members** page and invite people by email. Someone who already has an account must open **Teams** and choose **Accept** before you can make them a host. An invite to a new person expires after 7 days. Each invite has a role:

| Role | Can do |
|---|---|
| Member | See the team and host its events |
| Admin | Also invite and manage members, and create team events |
| Owner | Everything, including managing admins and deleting the team |

3. Under **Events → New**, create an event for the team:
   - **Round robin:** each booking goes to one free host.
   - **Collective:** a time is offered only when every host is free.
4. On the event's **Assignment** tab, choose the hosts. Don't share the link before you've done this.

Your team page is `https://cal.example.com/team/<team-url>`. It lists the team's events and its members' names, and anyone with the address can open it.

## Manage bookings

Reschedule or cancel from **Bookings**. The calendar event changes with it, and guests get an email. The person who booked can also use the links in their confirmation email, unless the event doesn't allow it. Extra guests they added don't get these links.

## If something is wrong

| Problem | Try this |
|---|---|
| **No free times are shown** | Check your hours under **Availability**. Then open **Connections**. If a calendar says **Needs attention**, follow the steps next to it. If one calendar can no longer be found, untick it |
| **Google Meet isn't in the location list** | Connect Google Calendar first. If Google Meet still isn't there, install it from `https://cal.example.com/apps/google-meet`, then reload the event |
| **A booking has no Meet link** | Open **Connections**, and check that a Google calendar is chosen under **Save bookings here**. Then check **Add to calendar** on the event's **Advanced** tab, because it overrides that setting. For a team event, each host checks their own **Save bookings here** |
| **An email didn't arrive** | Check the spam folder and the address, then ask your administrator |
| **"Too many attempts"** | Wait a minute and try again |
