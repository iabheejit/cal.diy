import { createInstance } from "i18next";
import { describe, expect, it } from "vitest";
import { loadTranslations } from "./server";

// The client creates i18next with only the user's locale resources (English strings are merged
// in beforehand), so plural forms missing in a locale must resolve through the unsuffixed key.
describe("team_invite_banner plurals", () => {
  it.each([
    ["ru", [2, 5, 11]],
    ["pl", [2, 5, 21]],
    ["ar", [2, 3, 11]],
    ["cs", [2, 3]],
    ["he", [2]],
  ])("falls back to real text for %s", async (locale, counts) => {
    const translations = await loadTranslations(locale, "common");
    const i18n = createInstance();
    await i18n.init({
      lng: locale,
      resources: { [locale]: { common: translations } },
      defaultNS: "common",
      interpolation: { escapeValue: false },
    });

    for (const count of counts) {
      const text = i18n.t("team_invite_banner", { count });
      expect(text).not.toBe("team_invite_banner");
      expect(text).toContain(String(count));
    }
  });

  it.each([
    [1, "You have 1 pending team invite"],
    [3, "You have 3 pending team invites"],
  ])("uses the right English wording for %i", async (count, expected) => {
    const translations = await loadTranslations("en", "common");
    const i18n = createInstance();
    await i18n.init({ lng: "en", resources: { en: { common: translations } }, defaultNS: "common" });

    expect(i18n.t("team_invite_banner", { count })).toBe(expected);
  });
});
