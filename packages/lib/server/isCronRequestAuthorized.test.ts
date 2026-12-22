import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isCronRequestAuthorized } from "./isCronRequestAuthorized";

const URL_WITHOUT_KEY = "https://cal.example.com/api/cron/job";

function request(authorization?: string, url = URL_WITHOUT_KEY) {
  const headers = new Headers();
  if (authorization !== undefined) headers.set("authorization", authorization);
  return { headers, url };
}

describe("isCronRequestAuthorized", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_API_KEY", "api-key");
    vi.stubEnv("CRON_SECRET", "secret");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("accepts the raw API key and the Bearer secret", () => {
    expect(isCronRequestAuthorized(request("api-key"))).toBe(true);
    expect(isCronRequestAuthorized(request("Bearer secret"))).toBe(true);
  });

  it("accepts each one while the other is unset", () => {
    vi.stubEnv("CRON_SECRET", undefined);
    expect(isCronRequestAuthorized(request("api-key"))).toBe(true);

    vi.stubEnv("CRON_SECRET", "secret");
    vi.stubEnv("CRON_API_KEY", undefined);
    expect(isCronRequestAuthorized(request("Bearer secret"))).toBe(true);
  });

  it.each([undefined, "", "   "])("refuses placeholder credentials when both secrets are %o", (value) => {
    vi.stubEnv("CRON_API_KEY", value);
    vi.stubEnv("CRON_SECRET", value);
    for (const credential of ["Bearer undefined", "Bearer ", "undefined", "null", "", "   ", undefined]) {
      expect(isCronRequestAuthorized(request(credential), { allowQueryKey: true })).toBe(false);
    }
  });

  it.each(["api-kez", "api-key-longer", "a", "Bearer api-key", "secret"])("refuses %s", (credential) => {
    expect(isCronRequestAuthorized(request(credential))).toBe(false);
  });

  it("reads the query key only when allowed", () => {
    const withQueryKey = request(undefined, `${URL_WITHOUT_KEY}?apiKey=api-key`);

    expect(isCronRequestAuthorized(withQueryKey)).toBe(false);
    expect(isCronRequestAuthorized(withQueryKey, { allowQueryKey: true })).toBe(true);
  });

  it("does not let a good query key rescue a bad header", () => {
    const badHeader = request("wrong", `${URL_WITHOUT_KEY}?apiKey=api-key`);

    expect(isCronRequestAuthorized(badHeader, { allowQueryKey: true })).toBe(false);
  });
});
