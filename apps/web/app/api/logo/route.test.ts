import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
  cookies: vi.fn(async () => ({ getAll: () => [] })),
}));
vi.mock("@lib/buildLegacyCtx", () => ({ buildLegacyRequest: vi.fn(() => ({})) }));

const fetchMock = vi.fn(
  async (_url: string) => new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } })
);

const getFetchedPath = async (query: string) => {
  const request = new NextRequest(`http://app.cal.local:3000/api/logo${query}`, {
    headers: { host: "app.cal.local:3000" },
  });
  const response = await GET(request, { params: Promise.resolve({}) });

  expect(response.status).toBe(200);
  return new URL(fetchMock.mock.calls[0][0]).pathname;
};

describe("GET /api/logo", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockClear();
  });

  it.each([
    ["", "/rein-logo.svg"],
    ["?type=logo", "/rein-logo.svg"],
    ["?type=logo-dark", "/rein-logo-dark.svg"],
    ["?type=icon", "/rein-logo-icon.svg"],
    ["?type=icon-dark", "/rein-logo-icon-dark.svg"],
    ["?type=favicon-32", "/favicon-32x32.png"],
    ["?type=unknown", "/rein-logo.svg"],
  ])("serves the default file for '%s'", async (query, path) => {
    expect(await getFetchedPath(query)).toBe(path);
  });
});
