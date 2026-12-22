// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { JOBS, runJobs } from "./run-jobs.mjs";

const API_KEY = "runner-test-key";
const BASE_URL = "https://cal.example.com";

const ok = () =>
  new Response(JSON.stringify({ sent: 2, ok: true, message: "private text" }), { status: 200 });

function setup(fetchImpl = vi.fn(async (_url: URL, _init: RequestInit) => ok())) {
  const log = vi.fn((_line: string) => {});
  const run = (overrides: { baseUrl?: string; apiKey?: string; timeoutMs?: number } = {}) =>
    runJobs({ baseUrl: BASE_URL, apiKey: API_KEY, fetchImpl, log, ...overrides });
  const output = () => log.mock.calls.map(([line]) => line).join("\n");
  return { fetchImpl, run, output };
}

describe("runJobs", () => {
  it("calls every job in order with the key in the authorization header", async () => {
    const { fetchImpl, run, output } = setup();

    await expect(run()).resolves.toBe(true);

    expect(fetchImpl.mock.calls.map(([url, init]) => `${init.method} ${url.href}`)).toEqual([
      `GET ${BASE_URL}/api/tasks/cron`,
      `POST ${BASE_URL}/api/cron/webhookTriggers`,
      `POST ${BASE_URL}/api/cron/bookingReminder`,
      `POST ${BASE_URL}/api/cron/changeTimeZone`,
      `GET ${BASE_URL}/api/tasks/cleanup`,
    ]);
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(init.headers).toEqual({ authorization: API_KEY });
      expect(init.redirect).toBe("error");
      expect(url.href).not.toContain(API_KEY);
    }
    expect(output()).toContain("sent=2 ok=true");
    expect(output()).not.toContain("private text");
    expect(output()).not.toContain(API_KEY);
  });

  it.each([
    ["an error status", async () => new Response(API_KEY, { status: 500 }), "status=500"],
    [
      "a network error",
      async (): Promise<Response> => {
        throw new TypeError(`could not send ${API_KEY}`);
      },
      "error=TypeError",
    ],
  ])("runs the remaining jobs after %s and reports failure", async (_name, failure, logged) => {
    const { fetchImpl, run, output } = setup();
    fetchImpl.mockImplementationOnce(failure);

    await expect(run()).resolves.toBe(false);

    expect(fetchImpl).toHaveBeenCalledTimes(JOBS.length);
    expect(output()).toContain(logged);
    expect(output()).not.toContain(API_KEY);
  });

  it.each([
    ["an HTML page", "<!doctype html><title>Welcome</title>"],
    ["a body cut off part way", '{"sent":'],
    ["an empty body", ""],
    ["a JSON array", "[]"],
  ])("treats a 200 with %s as a failure", async (_name, body) => {
    const { fetchImpl, run, output } = setup();
    fetchImpl.mockImplementationOnce(async () => new Response(body, { status: 200 }));

    await expect(run()).resolves.toBe(false);

    expect(fetchImpl).toHaveBeenCalledTimes(JOBS.length);
    expect(output()).toContain("tasks failed status=200 error=UnexpectedBody");
  });

  it("gives up on a job that does not answer and carries on", async () => {
    const { fetchImpl, run, output } = setup();
    fetchImpl.mockImplementationOnce(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        })
    );

    await expect(run({ timeoutMs: 10 })).resolves.toBe(false);

    expect(fetchImpl).toHaveBeenCalledTimes(JOBS.length);
    expect(output()).toContain("error=TimeoutError");
  });

  it.each([
    { baseUrl: "" },
    { apiKey: "" },
    { baseUrl: "not a url" },
    { baseUrl: "http://cal.example.com" },
  ])("makes no call with %o", async (overrides) => {
    const { fetchImpl, run } = setup();

    await expect(run(overrides)).resolves.toBe(false);

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each(["http://localhost:3000", "http://web.railway.internal:3000"])("allows %s", async (baseUrl) => {
    const { run } = setup();

    await expect(run({ baseUrl })).resolves.toBe(true);
  });
});
