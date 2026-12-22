import path from "node:path";
import process from "node:process";
import { randomString } from "@calcom/lib/random";
import type { BrowserContext } from "@playwright/test";
import { expect } from "@playwright/test";
import { test } from "./lib/fixtures";
import { REFUSED_MAILBOX_PREFIX, startSmtpSink } from "./lib/smtpSink";
import { bookTimeSlot, saveEventType, selectFirstAvailableTimeSlotNextMonth } from "./lib/testUtils";

test.describe.configure({ mode: "serial" });

// Optional evidence output; unset in CI so the test leaves no files behind.
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR;

test.describe("Teams journey", () => {
  test("create team, invite, accept, round-robin event, public booking", async ({
    page,
    users,
    prisma,
    browser,
  }) => {
    test.setTimeout(600_000);

    const owner = await users.create({ name: "Team Owner" });
    const mate = await users.create({ name: "Team Mate" });
    const suffix = randomString(5).toLowerCase();
    const teamName = `E2E Team ${suffix}`;
    const teamSlug = `e2e-team-${suffix}`;
    const eventTitle = `RR ${suffix}`;

    let teamId: number | undefined;
    const mateContexts: BrowserContext[] = [];
    const smtpSink = await startSmtpSink();
    const visitorContext = await browser.newContext({ timezoneId: "Europe/London", locale: "en-US" });

    try {
      await test.step("owner creates a team", async () => {
        await owner.apiLogin("/teams");
        await page.getByTestId("new-team-button").click();
        await page.getByLabel("Team name").fill(teamName);
        await page.getByLabel("Team URL").fill(teamSlug);
        await page.getByRole("button", { name: "Create team" }).click();
        await page.waitForURL(/\/settings\/teams\/\d+\/profile/);
        teamId = Number(/\/teams\/(\d+)\//.exec(page.url())?.[1]);
        expect(teamId).toBeGreaterThan(0);
      });

      await test.step("a refused invite email shows an error and saves nothing", async () => {
        const refusedEmail = `${REFUSED_MAILBOX_PREFIX}${suffix}@example.com`;
        await page.goto(`/settings/teams/${teamId}/members`);
        const form = page.getByTestId("invite-member-form");
        await form.getByLabel("Email").fill(refusedEmail);
        await form.getByRole("button", { name: "Invite", exact: true }).click();
        await expect(form.getByRole("alert")).toContainText("We couldn't send the invite email");
        await expect(form.getByLabel("Email")).toHaveValue(refusedEmail);
        await expect(page.getByText("Invite sent to")).toHaveCount(0);
        expect(await prisma.verificationToken.count({ where: { teamId } })).toBe(0);
      });

      await test.step("owner invites the existing user", async () => {
        const form = page.getByTestId("invite-member-form");
        await form.getByLabel("Email").fill(mate.email);
        await form.getByRole("button", { name: "Invite", exact: true }).click();
        await expect(page.getByText(`Invite sent to ${mate.email}`, { exact: false }).first()).toBeVisible();
        expect(smtpSink.accepted).toContain(mate.email);
      });

      await test.step("invited user sees the banner and accepts", async () => {
        const [mateContext, matePage] = await mate.apiLoginOnNewBrowser(browser);
        mateContexts.push(mateContext);
        await matePage.goto("/event-types");

        const banner = matePage.getByTestId("banner").filter({ hasText: "pending team invite" });
        await expect(banner).toHaveCount(1);
        await expect(banner).toContainText("You have 1 pending team invite");

        if (SCREENSHOT_DIR) {
          await matePage.setViewportSize({ width: 375, height: 700 });
          for (const scheme of ["light", "dark"] as const) {
            await matePage.emulateMedia({ colorScheme: scheme });
            await expect(banner).toBeVisible();
            await banner.screenshot({ path: path.join(SCREENSHOT_DIR, `invite-banner-375-${scheme}.png`) });
          }
          await matePage.emulateMedia({ colorScheme: "light" });
          await matePage.setViewportSize({ width: 1280, height: 720 });
        }

        await banner.getByRole("link", { name: "View invites" }).click();
        await matePage.waitForURL("**/teams");
        await matePage.getByRole("button", { name: "Accept" }).click();
        await expect(matePage.getByText("Pending invites")).toBeVisible();
        await expect(banner).toHaveCount(0);
        await expect(matePage.getByText(teamName)).toBeVisible();
      });

      await test.step("owner creates a round-robin event with both hosts", async () => {
        await page.goto("/event-types");
        await page.getByTestId("new-event-type").click();
        await page.getByTestId(`new-event-type-team-${teamId}`).click();
        await page.getByTestId("scheduling-type-round-robin").click();
        await page.fill("[name=title]", eventTitle);
        await page.fill("[name=length]", "30");
        await page.click("[type=submit]");
        await page.waitForURL(/\/event-types\/\d+/);

        const hostsPicker = page.getByTestId("round-robin-hosts");
        await hostsPicker.waitFor();
        for (const member of [owner, mate]) {
          await hostsPicker.getByRole("combobox").click();
          await page.getByRole("option", { name: member.name ?? "" }).click();
        }
        await expect(hostsPicker.locator("li", { hasText: owner.name ?? "" })).toBeVisible();
        await expect(hostsPicker.locator("li", { hasText: mate.name ?? "" })).toBeVisible();
        await saveEventType(page);
      });

      const eventType = await prisma.eventType.findFirstOrThrow({
        where: { teamId, title: eventTitle },
        select: { id: true, slug: true, hosts: { select: { userId: true } } },
      });
      expect(eventType.hosts.map((h) => h.userId).sort()).toEqual([owner.id, mate.id].sort());

      await test.step("visitor books from the public team page", async () => {
        const visitor = await visitorContext.newPage();
        const scheduleResponse = visitor.waitForResponse(
          (response) => response.url().includes("getSchedule") && response.status() === 200
        );
        await visitor.goto(`/team/${teamSlug}/${eventType.slug}`);
        // Team pages must read slots from this app's tRPC route; the v4.0.1 bug sent them to /api/v2/slots.
        expect((await scheduleResponse).url()).toContain("/api/trpc/");
        await selectFirstAvailableTimeSlotNextMonth(visitor);
        await bookTimeSlot(visitor);
        await expect(visitor.getByTestId("success-page")).toBeVisible();
      });

      const bookings = await prisma.booking.findMany({
        where: { eventTypeId: eventType.id },
        select: { userId: true },
      });
      expect(bookings).toHaveLength(1);
      expect([owner.id, mate.id]).toContain(bookings[0].userId);
    } finally {
      await smtpSink.stop();
      await Promise.all(mateContexts.map((c) => c.close()));
      await visitorContext.close();
      if (teamId) {
        await prisma.booking.deleteMany({ where: { eventType: { teamId } } });
        await prisma.team.deleteMany({ where: { id: teamId } });
      }
      await users.deleteAll();
    }
  });
});
