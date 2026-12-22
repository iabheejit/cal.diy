import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { TFunction } from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../i18n/locales/en/common.json";

const JOIN_LINK = "https://cal.example.test/signup?token=abc";

const translate = ((key: string, values: Record<string, string> = {}) =>
  Object.entries(values).reduce(
    (text, [name, value]) => text.replaceAll(`{{${name}}}`, String(value)),
    (en as Record<string, string>)[key] ?? key
  )) as unknown as TFunction;

async function renderInvite() {
  const { default: renderEmail } = await import("../renderEmail");
  return renderEmail("TeamInviteEmail", {
    language: translate,
    from: "Asha",
    to: "ravi@example.test",
    teamName: "Acme",
    joinLink: JOIN_LINK,
    isCalcomMember: false,
    isAutoJoin: false,
    isOrg: false,
    parentTeamName: undefined,
    isExistingUserMovedToOrg: false,
    prevLink: null,
    newLink: null,
  });
}

describe("TeamInviteEmail with its own app name and support address", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_APP_NAME", "Acme Cal");
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_MAIL_ADDRESS", "help@example.test");
    return () => vi.unstubAllEnvs();
  });

  it("names only this app, links to its support address and keeps the join link", async () => {
    const html = await renderInvite();

    expect(html).toContain("Asha has invited you to join their team Acme on Acme Cal.");
    expect(html).toContain('href="mailto:help@example.test"');
    expect(html).toContain(`href="${JOIN_LINK}"`);
    expect(html).not.toMatch(/cal\.diy|@cal\.com/i);
  });

  it("has no banner image and no slogan", async () => {
    const html = await renderInvite();

    expect(html).not.toContain("calendar-email-hero");
    expect(html).not.toContain("logo.png");
    expect(html).not.toContain("event-juggling");
  });
});

describe("calendar ids", () => {
  it("do not change with the app name", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_APP_NAME", "Acme Cal");
    const { default: getICalUID } = await import("../../lib/getICalUID");
    expect(getICalUID({ uid: "123" })).toBe("123@Cal.diy");
    vi.unstubAllEnvs();
  });
});

describe("translations that name the app", () => {
  const localesDir = path.resolve(__dirname, "../../../i18n/locales");
  const keys = ["email_team_invite|content|invited_to_regular_team", "onboarding_welcome_question"];

  it.each(readdirSync(localesDir))("%s takes the name from the installation", (locale) => {
    const texts: Record<string, string> = JSON.parse(
      readFileSync(path.join(localesDir, locale, "common.json"), "utf8")
    );
    for (const key of keys) {
      if (!texts[key]) continue;
      expect(texts[key].split("{{appName}}")).toHaveLength(2);
      expect(texts[key]).not.toContain("Cal.diy");
    }
  });
});
