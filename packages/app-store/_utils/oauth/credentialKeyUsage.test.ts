import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Google, Zoho and Zoom rows can have an empty `key`, so reading it directly is almost always a bug
const appStore = path.resolve(__dirname, "../..");
const FOLDERS = ["_utils/oauth", "googlecalendar", "zohocalendar", "zoomvideo"];
const DIRECT_USE = [
  /\b\w*(?:credential|row)\??\.key\b/i,
  /\{[^{}]*\bkey\b[^{}]*\}\s*=\s*(?:this\.)?\w*(?:credential|row)\b/i,
];

const ALLOWED = [
  // Refreshes the in-memory copy, where a non-empty key wins over the old envelope
  { file: "googlecalendar/lib/CalendarAuth.ts", line: "this.credential.key = token as Prisma.JsonValue;" },
  {
    file: "zoomvideo/lib/VideoApiAdapter.ts",
    line: "credential.key = newTokenObject as unknown as Prisma.JsonValue;",
  },
  // Error messages
  { file: "_utils/oauth/getTokenObjectFromCredential.ts", line: "Could not parse credential.key" },
  { file: "_utils/oauth/getTokenObjectFromCredential.ts", line: "credential.key is not set" },
];

const sourceFiles = FOLDERS.flatMap((folder) =>
  readdirSync(path.join(appStore, folder), { recursive: true, encoding: "utf8" })
    .map((file) => `${folder}/${file}`)
    .filter((file) => /\.tsx?$/.test(file) && !/node_modules|__tests__|__mocks__|\.test\./.test(file))
);

describe("direct credential key use", () => {
  const uses = sourceFiles.flatMap((file) =>
    readFileSync(path.join(appStore, file), "utf8")
      .split("\n")
      .filter((line) => DIRECT_USE.some((pattern) => pattern.test(line)))
      .map((line) => ({ file, line }))
  );
  const isAllowed = (use: { file: string; line: string }, allowed: (typeof ALLOWED)[number]) =>
    use.file === allowed.file && use.line.includes(allowed.line);

  it("only happens in the named exceptions", () => {
    expect(sourceFiles.length).toBeGreaterThan(10);
    expect(uses.filter((use) => !ALLOWED.some((allowed) => isAllowed(use, allowed)))).toEqual([]);
  });

  it("has no stale exception", () => {
    expect(ALLOWED.filter((allowed) => !uses.some((use) => isAllowed(use, allowed)))).toEqual([]);
  });
});
