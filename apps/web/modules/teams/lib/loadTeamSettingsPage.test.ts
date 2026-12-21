import { ErrorCode } from "@calcom/lib/errorCodes";
import { ErrorWithCode } from "@calcom/lib/errors";
import { MembershipRole } from "@calcom/prisma/enums";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getServerSession = vi.fn();
const getViewerRole = vi.fn();
const getForMember = vi.fn();

vi.mock("@calcom/features/auth/lib/getServerSession", () => ({
  getServerSession: (...args: unknown[]) => getServerSession(...args),
}));
vi.mock("@calcom/features/teams/di/TeamService.container", () => ({
  getTeamService: () => ({ getViewerRole, getForMember }),
}));
vi.mock("@lib/buildLegacyCtx", () => ({ buildLegacyRequest: vi.fn(() => ({})) }));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({})),
  headers: vi.fn(async () => ({})),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));

import { loadTeamSettingsPage } from "./loadTeamSettingsPage";

const path = "/settings/teams/1/profile";

describe("loadTeamSettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getServerSession.mockResolvedValue({ user: { id: 5 } });
    getViewerRole.mockResolvedValue(MembershipRole.ADMIN);
  });

  it("redirects to login when there is no session", async () => {
    getServerSession.mockResolvedValue(null);
    await expect(loadTeamSettingsPage({ rawTeamId: "1", path })).rejects.toThrow(
      `NEXT_REDIRECT:/auth/login?callbackUrl=${encodeURIComponent(path)}`
    );
    expect(getViewerRole).not.toHaveBeenCalled();
  });

  it.each(["2147483648", "0", "abc", "-1", "1.5"])("returns notFound for team id %s", async (rawTeamId) => {
    await expect(loadTeamSettingsPage({ rawTeamId, path })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(getViewerRole).not.toHaveBeenCalled();
  });

  it("accepts the largest Postgres INT4 id", async () => {
    await expect(loadTeamSettingsPage({ rawTeamId: "2147483647", path })).resolves.toMatchObject({
      teamId: 2147483647,
    });
  });

  it("resolves the viewer role without loading the full team", async () => {
    await expect(loadTeamSettingsPage({ rawTeamId: "1", path })).resolves.toEqual({
      teamId: 1,
      viewerId: 5,
      role: MembershipRole.ADMIN,
    });
    expect(getViewerRole).toHaveBeenCalledWith({ teamId: 1, userId: 5 });
    expect(getForMember).not.toHaveBeenCalled();
  });

  it("turns a service NotFound into notFound and rethrows other errors", async () => {
    getViewerRole.mockRejectedValueOnce(ErrorWithCode.Factory.NotFound("Team not found"));
    await expect(loadTeamSettingsPage({ rawTeamId: "1", path })).rejects.toThrow("NEXT_NOT_FOUND");

    getViewerRole.mockRejectedValueOnce(new ErrorWithCode(ErrorCode.InternalServerError, "boom"));
    await expect(loadTeamSettingsPage({ rawTeamId: "1", path })).rejects.toThrow("boom");
  });
});
