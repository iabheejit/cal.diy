import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ measure: vi.fn(), createTrace: vi.fn(), traceError: vi.fn() }));

vi.mock("./perfObserver", () => ({ performance: { mark: vi.fn(), measure: mocks.measure } }));
vi.mock("@calcom/lib/tracing/factory", () => ({
  distributedTracing: {
    createTrace: mocks.createTrace.mockReturnValue({ traceId: "trace" }),
    getTracingLogger: () => ({ error: mocks.traceError }),
  },
}));

import { inspect } from "node:util";
import { defaultResponder } from "./defaultResponder";

describe("defaultResponder", () => {
  it("keeps the query string out of trace metadata and performance marks", async () => {
    const req = { method: "GET", url: "/api/callback?code=SENTINEL_CODE&state=SENTINEL" } as NextApiRequest;
    const res = { json: vi.fn(), setHeader: vi.fn(), writableEnded: true } as unknown as NextApiResponse;

    await defaultResponder(vi.fn().mockResolvedValue(undefined))(req, res);

    expect(mocks.createTrace).toHaveBeenCalledWith("api_request", {
      meta: { method: "GET", url: "/api/callback" },
    });
    expect(mocks.measure).toHaveBeenCalledWith("[OK][$1] GET '/api/callback'", "Start", "End");
  });

  describe("a failed request to a provider", () => {
    afterEach(() => vi.restoreAllMocks());

    const providerError = () =>
      Object.assign(new Error("Request failed with status code 400"), {
        config: { data: "client_secret=SENTINEL", headers: { Authorization: "Bearer SENTINEL" } },
      });

    it.each([
      ["thrown as it is", providerError],
      ["thrown as a cause", () => new Error("Could not connect", { cause: providerError() })],
    ])("prints neither token nor body when %s", async (_name, build) => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const req = { method: "GET", url: "/api/callback" } as NextApiRequest;
      const res = {
        json: vi.fn(),
        status: vi.fn().mockReturnThis(),
        setHeader: vi.fn(),
      } as unknown as NextApiResponse;

      await defaultResponder(vi.fn().mockRejectedValue(build()))(req, res);

      expect(consoleError).toHaveBeenCalled();
      const logged = inspect([consoleError.mock.calls, mocks.traceError.mock.calls], { depth: null });
      expect(logged).toContain(build().message);
      expect(logged).not.toContain("SENTINEL");
    });
  });
});
