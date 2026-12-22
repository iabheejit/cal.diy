import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const pagesDir = path.resolve(__dirname, "../../pages");

function findTestFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return findTestFiles(fullPath);
    return TEST_FILE.test(entry.name) ? [path.relative(pagesDir, fullPath)] : [];
  });
}

describe("apps/web/pages", () => {
  // Next.js turns every file under pages into a public route, so a test file there would be served.
  it("contains no test or spec files", () => {
    expect(findTestFiles(pagesDir)).toEqual([]);
  });
});
