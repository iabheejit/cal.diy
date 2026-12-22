import type { PrismaClient } from "@calcom/prisma";
import { Prisma } from "@calcom/prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleWebhookScheduledTriggers } from "./handleWebhookScheduledTriggers";

function job(id: number) {
  return {
    id,
    jobName: null,
    subscriberUrl: `https://example.com/hook-${id}?token=url-token`,
    payload: "{}",
    webhook: { secret: "secret", version: "2021-10-20" },
  };
}

function mockPrisma(jobs: ReturnType<typeof job>[]) {
  return {
    webhookScheduledTriggers: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      findMany: vi.fn().mockResolvedValue(jobs),
      delete: vi.fn().mockResolvedValue({}),
    },
  };
}

describe("handleWebhookScheduledTriggers delivery", () => {
  const mockFetch = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch);
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockFetch.mockReset();
    mockFetch.mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not send a row another run has already removed", async () => {
    const prisma = mockPrisma([job(1), job(2)]);
    prisma.webhookScheduledTriggers.delete.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("gone", { code: "P2025", clientVersion: "test" })
    );

    const summary = await handleWebhookScheduledTriggers(prisma as unknown as PrismaClient);

    expect(summary).toEqual({ expired: 0, sent: 1, failed: 0, skipped: 1 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toContain("hook-2");
  });

  it("counts timeouts and error statuses as failed, with a time limit on each request", async () => {
    mockFetch
      .mockRejectedValueOnce(new DOMException("timed out", "TimeoutError"))
      .mockResolvedValueOnce({ ok: false });

    const summary = await handleWebhookScheduledTriggers(
      mockPrisma([job(1), job(2), job(3)]) as unknown as PrismaClient
    );

    expect(summary).toEqual({ expired: 0, sent: 1, failed: 2, skipped: 0 });
    for (const [, options] of mockFetch.mock.calls) expect(options.signal).toBeDefined();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("url-token");
  });

  it("waits for the sends before returning", async () => {
    let delivered = false;
    mockFetch.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => {
            delivered = true;
            resolve({ ok: true });
          }, 10)
        )
    );

    await handleWebhookScheduledTriggers(mockPrisma([job(1)]) as unknown as PrismaClient);

    expect(delivered).toBe(true);
  });
});
