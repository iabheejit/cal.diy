import { HttpError } from "@calcom/lib/http-error";
import { TimeFormat } from "@calcom/lib/timeFormat";
import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import en from "../../../../../../packages/i18n/locales/en/common.json";
import { getError } from "./BookEventForm";

const translations: Record<string, unknown> = en;
const t = ((key: string, values?: Record<string, string | number>) => {
  const template = translations[key];
  const text = typeof template === "string" ? template : key;
  return text.replace(/{{(\w+)}}/g, (_match, name) => String(values?.[name] ?? ""));
}) as TFunction;

const callGetError = (dataError: unknown) =>
  getError({
    globalError: undefined,
    dataError,
    t,
    responseVercelIdHeader: null,
    timeFormat: TimeFormat.TWENTY_FOUR_HOUR,
    timezone: "UTC",
    language: "en",
  });

describe("BookEventForm getError", () => {
  it("shows a translated message with the wait time for a 429", () => {
    const error = new HttpError({
      statusCode: 429,
      message: "Rate limit exceeded. Try again in 42 seconds.",
    });

    expect(callGetError(error)).toBe("Too many booking attempts. Try again in 42 seconds.");
  });

  it("falls back to a message without the wait time when the server gave none", () => {
    const error = new HttpError({ statusCode: 429, message: "Too Many Requests" });

    expect(callGetError(error)).toBe("Too many booking attempts. Wait a moment, then try again.");
  });

  it("never shows the raw English server message", () => {
    const error = new HttpError({
      statusCode: 429,
      message: "Rate limit exceeded. Try again in 5 seconds.",
    });

    expect(String(callGetError(error))).not.toContain("Rate limit exceeded");
  });
});
