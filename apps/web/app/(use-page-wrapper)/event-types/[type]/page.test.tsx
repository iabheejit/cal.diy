import { existsSync } from "node:fs";
import { join } from "node:path";
import { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const VIEWER_ID = 7;
const TEAM_ID = 42;

const mocks = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn(),
  caller: vi.fn(),
  checkPermission: vi.fn(),
}));

vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: mocks.redirect }));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
  cookies: vi.fn().mockResolvedValue({ getAll: () => [] }),
}));
vi.mock("@calcom/features/auth/lib/getServerSession", () => ({
  getServerSession: vi.fn().mockResolvedValue({ user: { id: 7 } }),
}));
vi.mock("@lib/buildLegacyCtx", () => ({ buildLegacyRequest: vi.fn() }));
vi.mock("app/_trpc/context", () => ({
  createRouterCaller: vi.fn().mockResolvedValue({ get: (...args: unknown[]) => mocks.caller(...args) }),
  getTRPCContext: vi.fn(),
}));
vi.mock("app/_utils", () => ({ _generateMetadata: vi.fn() }));
vi.mock("@calcom/trpc/server/routers/viewer/eventTypes/_router", () => ({ eventTypesRouter: {} }));
vi.mock("@calcom/web/modules/event-types/components/EventTypeWebWrapper", () => ({
  EventTypeWebWrapper: () => null,
}));
vi.mock("@calcom/features/teams/di/TeamPermissionService.container", () => ({
  getTeamPermissionService: () => ({ checkPermission: mocks.checkPermission }),
}));

import ServerPage from "./page";

type Element = { props: { permissions: unknown } };

const render = async (): Promise<Element> =>
  (await ServerPage({ params: Promise.resolve({ type: "1" }) } as never)) as unknown as Element;

describe("event-types/[type] page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls notFound when the cached call throws NOT_FOUND", async () => {
    mocks.caller.mockRejectedValue(new TRPCError({ code: "NOT_FOUND" }));
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.notFound).toHaveBeenCalled();
  });

  it("calls notFound when the cached call throws FORBIDDEN", async () => {
    mocks.caller.mockRejectedValue(new TRPCError({ code: "FORBIDDEN" }));
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.notFound).toHaveBeenCalled();
  });

  it("does not swallow unrelated errors", async () => {
    mocks.caller.mockRejectedValue(new TRPCError({ code: "INTERNAL_SERVER_ERROR" }));
    await expect(render()).rejects.toThrow();
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it("calls notFound when the result has no event type", async () => {
    mocks.caller.mockResolvedValue({ eventType: null });
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("gives the personal owner every permission", async () => {
    mocks.caller.mockResolvedValue({ eventType: { teamId: null, users: [{ id: VIEWER_ID }] } });
    const el = await render();
    expect(el.props.permissions).toEqual({
      eventTypes: { canRead: true, canCreate: true, canUpdate: true, canDelete: true },
    });
    expect(mocks.checkPermission).not.toHaveBeenCalled();
  });

  it("calls notFound for a personal event the viewer does not own", async () => {
    mocks.caller.mockResolvedValue({ eventType: { teamId: null, users: [{ id: 999 }] } });
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("gives a team MEMBER only the flags TeamPermissionService returns", async () => {
    mocks.caller.mockResolvedValue({ eventType: { teamId: TEAM_ID, users: [] } });
    mocks.checkPermission.mockImplementation(async ({ permission }: { permission: string }) =>
      permission.endsWith(".read")
    );
    const el = await render();
    expect(el.props.permissions).toEqual({
      eventTypes: { canRead: true, canCreate: false, canUpdate: false, canDelete: false },
    });
    expect(mocks.checkPermission).toHaveBeenCalledWith(
      expect.objectContaining({ userId: VIEWER_ID, teamId: TEAM_ID })
    );
  });

  it("calls notFound when the viewer has no read permission on the team", async () => {
    mocks.caller.mockResolvedValue({ eventType: { teamId: TEAM_ID, users: [] } });
    mocks.checkPermission.mockResolvedValue(false);
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  // A loading.tsx makes Next flush a 200 skeleton before notFound() runs, so a missing or foreign event answered 200.
  it("has no loading.tsx in the segment, so notFound() can still set a 404 status", () => {
    expect(existsSync(join(__dirname, "loading.tsx"))).toBe(false);
  });
});
