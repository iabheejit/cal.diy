import process from "node:process";
import { clearInProcessRateLimitStore } from "@calcom/lib/inProcessRateLimiter";
import { TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCallerFactory } from "../../../trpc";
import { slotsRouter } from "./_router";

vi.mock("./getSchedule.handler", () => ({ getScheduleHandler: vi.fn().mockResolvedValue({ slots: {} }) }));
vi.mock("./reserveSlot.handler", () => ({ reserveSlotHandler: vi.fn().mockResolvedValue({ uid: "u" }) }));

const createCaller = createCallerFactory(slotsRouter);

function callerFor(ip: string | undefined, extraHeaders: Record<string, string> = {}) {
  const headers: Record<string, string> = { ...extraHeaders };
  if (ip) headers["x-real-ip"] = ip;
  return createCaller({ req: { headers, cookies: {} }, res: {}, prisma: {} } as never);
}

const scheduleInput = {
  startTime: "2026-01-01T00:00:00.000Z",
  endTime: "2026-01-31T00:00:00.000Z",
  eventTypeSlug: "intro",
  usernameList: ["someone"],
  timeZone: "Europe/London",
};
const reserveInput = {
  slotUtcStartDate: "2026-01-02T10:00:00.000Z",
  slotUtcEndDate: "2026-01-02T10:30:00.000Z",
  eventTypeId: 1,
};

async function expectTooManyRequests(call: () => Promise<unknown>) {
  try {
    await call();
  } catch (error) {
    expect(error).toBeInstanceOf(TRPCError);
    expect((error as TRPCError).code).toBe("TOO_MANY_REQUESTS");
    expect(getHTTPStatusCodeFromError(error as TRPCError)).toBe(429);
    return;
  }
  throw new Error("expected the call to be rate limited");
}

describe("slots router rate limiting", () => {
  beforeEach(() => {
    vi.stubEnv("UNKEY_ROOT_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_IS_E2E", "");
    clearInProcessRateLimitStore();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("getSchedule allows 200 calls per minute per IP and returns 429 on call 201", async () => {
    const caller = callerFor("203.0.113.5");
    for (let i = 0; i < 200; i++) await caller.getSchedule(scheduleInput);
    await expectTooManyRequests(() => caller.getSchedule(scheduleInput));
  });

  it("reserveSlot allows 200 calls per minute per IP and returns 429 on call 201", async () => {
    const caller = callerFor("203.0.113.6");
    for (let i = 0; i < 200; i++) await caller.reserveSlot(reserveInput);
    await expectTooManyRequests(() => caller.reserveSlot(reserveInput));
  });

  it("a second network is still served while the first is limited", async () => {
    const first = callerFor("203.0.113.7");
    for (let i = 0; i < 200; i++) await first.getSchedule(scheduleInput);
    await expectTooManyRequests(() => first.getSchedule(scheduleInput));
    await expect(callerFor("198.51.100.9").getSchedule(scheduleInput)).resolves.toEqual({ slots: {} });
  });

  it("limits getSchedule and reserveSlot separately", async () => {
    const caller = callerFor("203.0.113.8");
    for (let i = 0; i < 200; i++) await caller.getSchedule(scheduleInput);
    await expectTooManyRequests(() => caller.getSchedule(scheduleInput));
    await expect(caller.reserveSlot(reserveInput)).resolves.toEqual({ uid: "u" });
  });

  it("cannot be dodged by changing forwarding headers", async () => {
    for (let i = 0; i < 200; i++) {
      await callerFor("203.0.113.9", {
        "x-forwarded-for": `10.0.0.${i % 250}`,
        "cf-connecting-ip": `10.1.0.${i % 250}`,
      }).getSchedule(scheduleInput);
    }
    await expectTooManyRequests(() =>
      callerFor("203.0.113.9", { "x-forwarded-for": "9.9.9.9", "true-client-ip": "8.8.8.8" }).getSchedule(
        scheduleInput
      )
    );
  });

  it("does not put visitors without a usable x-real-ip into one shared bucket", async () => {
    const caller = callerFor(undefined);
    for (let i = 0; i < 300; i++) await caller.getSchedule(scheduleInput);
    await expect(
      callerFor(undefined, { "x-real-ip": "garbage" }).getSchedule(scheduleInput)
    ).resolves.toEqual({
      slots: {},
    });
  });

  it("does not limit when NEXT_PUBLIC_IS_E2E is 1", async () => {
    vi.stubEnv("NEXT_PUBLIC_IS_E2E", "1");
    const caller = callerFor("203.0.113.10");
    for (let i = 0; i < 250; i++) await caller.getSchedule(scheduleInput);
  });

  describe("over the HTTP batch link", () => {
    // The booker sends several slot queries in one request, so a batch is the shape real traffic has.
    async function batch(ip: string, procedures: string[]) {
      const input = Object.fromEntries(
        procedures.map((name, index) => [
          String(index),
          { json: name === "reserveSlot" ? reserveInput : scheduleInput },
        ])
      );
      const isMutation = procedures.every((name) => name === "reserveSlot");
      const url = `http://localhost/api/trpc/${procedures.join(",")}?batch=1`;
      const request = isMutation
        ? new Request(url, {
            method: "POST",
            headers: { "x-real-ip": ip, "content-type": "application/json" },
            body: JSON.stringify(input),
          })
        : new Request(`${url}&input=${encodeURIComponent(JSON.stringify(input))}`, {
            headers: { "x-real-ip": ip },
          });
      const response = await fetchRequestHandler({
        endpoint: "/api/trpc",
        req: request,
        router: slotsRouter,
        createContext: async () => ({ req: { headers: { "x-real-ip": ip }, cookies: {} }, res: {} }) as never,
      });
      return { status: response.status, body: (await response.json()) as Array<Record<string, unknown>> };
    }

    it("answers HTTP 429 with TOO_MANY_REQUESTS when every call in the batch is limited", async () => {
      for (let i = 0; i < 200; i++) await batch("203.0.113.20", ["getSchedule"]);
      const { status, body } = await batch("203.0.113.20", ["getSchedule", "getSchedule"]);
      expect(status).toBe(429);
      for (const entry of body) {
        expect(JSON.stringify(entry)).toContain("TOO_MANY_REQUESTS");
      }
    });

    it("counts each call in a batch, so batching cannot dodge the limit", async () => {
      for (let i = 0; i < 100; i++) await batch("203.0.113.21", ["getSchedule", "getSchedule"]);
      const { status } = await batch("203.0.113.21", ["getSchedule"]);
      expect(status).toBe(429);
    });

    it("keeps reserveSlot available over HTTP while getSchedule is limited", async () => {
      for (let i = 0; i < 200; i++) await batch("203.0.113.22", ["getSchedule"]);
      expect((await batch("203.0.113.22", ["getSchedule", "getSchedule"])).status).toBe(429);
      const reserve = await batch("203.0.113.22", ["reserveSlot"]);
      expect(reserve.status).toBe(200);
    });
  });
});
