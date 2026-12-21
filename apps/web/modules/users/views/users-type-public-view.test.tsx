import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("users-type-public-view", () => {
  it("does not call useTheme, which would override the Booker's own theme from eventData.profile", () => {
    const source = readFileSync(join(__dirname, "users-type-public-view.tsx"), "utf8");

    expect(source).not.toMatch(/useTheme/);
  });
});
