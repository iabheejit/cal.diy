import { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCallerFactory } from "../trpc";
import { loggedInViewerRouter } from "./loggedInViewer/_router";
import { authRouter } from "./viewer/auth/_router";
import { eventTypesRouter } from "./viewer/eventTypes/_router";
import { teamsRouter } from "./viewer/teams/_router";

const limiter = vi.hoisted(() => vi.fn());
vi.mock("@calcom/lib/rateLimit", () => ({ rateLimiter: () => limiter }));

vi.mock("@calcom/features/auth/lib/userFromSessionUtils", () => ({
  getUserSession: vi.fn().mockResolvedValue({
    user: { id: 42, email: "owner@example.com", name: "Owner", locale: "en" },
    session: { user: { id: 42 } },
  }),
}));
vi.mock("@calcom/prisma", () => ({ prisma: {}, default: {} }));
vi.mock("@calcom/features/auth/lib/verifyEmail", () => ({
  sendEmailVerification: vi.fn(),
  sendEmailVerificationByCode: vi.fn(),
}));
vi.mock("@calcom/features/eventtypes/lib/getEventTypesByViewer", () => ({ getEventTypesByViewer: vi.fn() }));
vi.mock("@calcom/features/teams/di/TeamService.container", () => ({ getTeamService: vi.fn() }));

const ctx = (headers: Record<string, string> = { "x-real-ip": "203.0.113.5" }) =>
  ({ req: { headers, cookies: {} }, res: {}, prisma: {} }) as never;

type Case = {
  name: string;
  type: "core" | "common";
  identifier: string;
  call: () => Promise<unknown>;
};

const teams = createCallerFactory(teamsRouter)(ctx());
const auth = createCallerFactory(authRouter)(ctx());
const loggedIn = createCallerFactory(loggedInViewerRouter)(ctx());
const eventTypes = createCallerFactory(eventTypesRouter)(ctx());

// Every tRPC procedure that calls the limiter. A bare HttpError reaching the client would be a 500,
// so each row also proves the procedure's middleware turns it into HTTP 429.
const cases: Case[] = [
  {
    name: "teams.create",
    type: "core",
    identifier: "teamCreate:42",
    call: () => teams.create({ name: "Acme" }),
  },
  {
    name: "teams.inviteMember",
    type: "core",
    identifier: "teamInvite:42",
    call: () => teams.inviteMember({ teamId: 1, email: "new@example.com" }),
  },
  {
    name: "teams.update",
    type: "common",
    identifier: "teamMutation:42",
    call: () => teams.update({ teamId: 1, name: "Acme 2" }),
  },
  {
    name: "teams.delete",
    type: "common",
    identifier: "teamMutation:42",
    call: () => teams.delete({ teamId: 1 }),
  },
  {
    name: "teams.acceptInvite",
    type: "common",
    identifier: "teamMutation:42",
    call: () => teams.acceptInvite({ teamId: 1 }),
  },
  {
    name: "auth.resendVerifyEmail",
    type: "core",
    identifier: "resendVerifyEmail:42",
    call: () => auth.resendVerifyEmail(),
  },
  {
    name: "auth.sendVerifyEmailCode",
    type: "core",
    identifier: "sendVerifyEmailCode:",
    call: () => auth.sendVerifyEmailCode({ email: "visitor@example.com", language: "en" }),
  },
  {
    name: "auth.verifyCodeUnAuthenticated",
    type: "common",
    identifier: "emailVerifyCodeIp:",
    call: () => auth.verifyCodeUnAuthenticated({ email: "visitor@example.com", code: "123456" }),
  },
  {
    name: "loggedInViewer.addSecondaryEmail",
    type: "core",
    identifier: "addSecondaryEmail:42",
    call: () => loggedIn.addSecondaryEmail({ email: "second@example.com" }),
  },
  {
    name: "eventTypes.getByViewer",
    type: "common",
    identifier: "eventTypes:getByViewer:42",
    call: () => eventTypes.getByViewer(),
  },
  {
    name: "eventTypes.getUserEventGroups",
    type: "common",
    identifier: "eventTypes:getUserProfiles:42",
    call: () => eventTypes.getUserEventGroups(),
  },
  {
    name: "eventTypes.getEventTypesFromGroup",
    type: "common",
    identifier: "eventTypes:getEventTypesFromGroup:42",
    call: () => eventTypes.getEventTypesFromGroup({ group: { teamId: null, parentId: null } }),
  },
  {
    name: "eventTypes.getActiveOnOptions",
    type: "common",
    identifier: "eventTypes:getActiveOnOptions.handler:42",
    call: () => eventTypes.getActiveOnOptions({}),
  },
  {
    name: "eventTypes.list",
    type: "common",
    identifier: "eventTypes:list:42",
    call: () => eventTypes.list(),
  },
];

describe.each(cases)("$name when rate limited", ({ type, identifier, call }) => {
  beforeEach(() => {
    limiter.mockReset();
    limiter.mockResolvedValue({ success: false, limit: 10, remaining: 0, reset: Date.now() + 30_000 });
  });

  it("answers TOO_MANY_REQUESTS with HTTP 429, not 500", async () => {
    const error = await call().then(
      () => null,
      (caught: unknown) => caught
    );

    expect(error).toBeInstanceOf(TRPCError);
    expect((error as TRPCError).code).toBe("TOO_MANY_REQUESTS");
    expect(getHTTPStatusCodeFromError(error as TRPCError)).toBe(429);
  });

  it(`checks the ${type} limit under ${identifier}`, async () => {
    await call().catch(() => undefined);

    expect(limiter).toHaveBeenCalledTimes(1);
    const args = limiter.mock.calls[0][0];
    expect(args.rateLimitingType ?? "core").toBe(type);
    expect(args.identifier.startsWith(identifier)).toBe(true);
    expect(args.identifier).not.toContain("203.0.113.5");
    expect(args.identifier).not.toContain("visitor@example.com");
  });
});

describe("auth.verifyCodeUnAuthenticated per-email limit", () => {
  it("answers HTTP 429, not invalid_code, when only the email key is limited", async () => {
    limiter.mockReset();
    limiter
      .mockResolvedValueOnce({ success: true, limit: 200, remaining: 199, reset: Date.now() + 30_000 })
      .mockResolvedValueOnce({ success: false, limit: 10, remaining: 0, reset: Date.now() + 30_000 });

    const error = await auth.verifyCodeUnAuthenticated({ email: "visitor@example.com", code: "123456" }).then(
      () => null,
      (caught: unknown) => caught
    );

    expect(error).toBeInstanceOf(TRPCError);
    expect((error as TRPCError).code).toBe("TOO_MANY_REQUESTS");
    expect(limiter.mock.calls[1][0].identifier.startsWith("emailVerifyCode.")).toBe(true);
  });

  it("still reports a wrong code as invalid_code when not limited", async () => {
    limiter.mockReset();
    limiter.mockResolvedValue({ success: true, limit: 10, remaining: 9, reset: Date.now() + 30_000 });

    const error = await auth.verifyCodeUnAuthenticated({ email: "visitor@example.com", code: "000000" }).then(
      () => null,
      (caught: unknown) => caught
    );

    expect((error as TRPCError).code).toBe("BAD_REQUEST");
    expect((error as TRPCError).message).toBe("invalid_code");
  });
});
