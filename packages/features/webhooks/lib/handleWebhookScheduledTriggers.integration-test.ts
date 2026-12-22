import { prisma } from "@calcom/prisma";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { handleWebhookScheduledTriggers } from "./handleWebhookScheduledTriggers";

const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const subscriberUrl = `https://example.com/${runId}`;

describe("handleWebhookScheduledTriggers (Postgres)", () => {
  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => {
    await prisma.webhookScheduledTriggers.deleteMany({ where: { subscriberUrl } });
  });

  it("sends each row once when two runs overlap", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response());
    vi.stubGlobal("fetch", fetchMock);
    await prisma.webhookScheduledTriggers.createMany({
      data: Array.from({ length: 5 }, (_, i) => ({
        subscriberUrl,
        payload: JSON.stringify({ i }),
        startAfter: new Date(Date.now() - 1000),
      })),
    });

    await Promise.all([handleWebhookScheduledTriggers(prisma), handleWebhookScheduledTriggers(prisma)]);

    const bodies = fetchMock.mock.calls.filter(([url]) => url === subscriberUrl).map(([, init]) => init.body);
    expect(bodies.sort()).toEqual([0, 1, 2, 3, 4].map((i) => JSON.stringify({ i })));
  });
});
