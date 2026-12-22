import { beforeEach, describe, expect, it, vi } from "vitest";

const findUnique = vi.hoisted(() => vi.fn());
vi.mock("@calcom/prisma", () => ({ prisma: { app: { findUnique } } }));

import { withoutUnavailableCalVideo } from "./isCalVideoAvailable";

const link = { type: "link", link: "https://example.com/meet" };
const calVideo = { type: "integrations:daily" };

describe("withoutUnavailableCalVideo", () => {
  beforeEach(() => findUnique.mockReset());

  it.each([
    ["never set up", null],
    ["switched off", { enabled: false, keys: { api_key: "key" } }],
    ["missing its key", { enabled: true, keys: { api_key: "" } }],
  ])("hides Cal Video when it is %s", async (_name, app) => {
    findUnique.mockResolvedValue(app);
    expect(await withoutUnavailableCalVideo([calVideo, link])).toEqual([link]);
  });

  it("keeps Cal Video when it works", async () => {
    findUnique.mockResolvedValue({ enabled: true, keys: { api_key: "key" } });
    expect(await withoutUnavailableCalVideo([calVideo, link])).toEqual([calVideo, link]);
  });

  it("does not query when Cal Video is not used", async () => {
    expect(await withoutUnavailableCalVideo([link])).toEqual([link]);
    expect(findUnique).not.toHaveBeenCalled();
  });
});
