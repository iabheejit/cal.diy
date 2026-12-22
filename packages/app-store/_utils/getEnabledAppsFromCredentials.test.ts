import "@calcom/testing/lib/__mocks__/prisma";
import { describe, expect, it, vi } from "vitest";
import getEnabledAppsFromCredentials from "./getEnabledAppsFromCredentials";

const { isCalVideoAvailable } = vi.hoisted(() => ({ isCalVideoAvailable: vi.fn() }));
vi.mock("../dailyvideo/lib/isCalVideoAvailable", () => ({ isCalVideoAvailable }));

const slugs = async () =>
  (await getEnabledAppsFromCredentials([], { filterOnCredentials: true })).map(({ slug }) => slug);

describe("getEnabledAppsFromCredentials", () => {
  it("offers Cal Video without a connection when it is set up", async () => {
    isCalVideoAvailable.mockResolvedValue(true);
    expect(await slugs()).toContain("daily-video");
  });

  it("does not offer Cal Video when it is not set up", async () => {
    isCalVideoAvailable.mockResolvedValue(false);
    expect(await slugs()).not.toContain("daily-video");
  });
});
