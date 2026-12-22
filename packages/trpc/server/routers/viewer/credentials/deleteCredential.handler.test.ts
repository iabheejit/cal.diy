import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteCredentialHandler } from "./deleteCredential.handler";

const { prismaMock, revokeOAuthToken, getUserAdminTeams } = vi.hoisted(() => ({
  prismaMock: {
    credential: { findFirst: vi.fn(), findMany: vi.fn(), delete: vi.fn() },
    eventType: { findMany: vi.fn() },
  },
  revokeOAuthToken: vi.fn(),
  getUserAdminTeams: vi.fn(),
}));

vi.mock("@calcom/prisma", () => ({ prisma: prismaMock, default: prismaMock, bookingMinimalSelect: {} }));
vi.mock("@calcom/app-store/_utils/oauth/revokeOAuthToken", () => ({ revokeOAuthToken }));
vi.mock("@calcom/features/users/repositories/UserRepository", () => ({
  UserRepository: class {
    getUserAdminTeams = getUserAdminTeams;
  },
}));

const remove = (teamId?: number) =>
  deleteCredentialHandler({
    ctx: { user: { id: 1, metadata: {} } },
    input: { id: 7, teamId },
  } as unknown as Parameters<typeof deleteCredentialHandler>[0]);

describe("deleteCredentialHandler", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    prismaMock.credential.findFirst.mockImplementation(async ({ where }) =>
      where.type
        ? null
        : {
            id: 7,
            type: "zoom_video",
            key: {},
            userId: null,
            teamId: 9,
            app: { slug: "zoom", categories: ["video"], dirName: "zoomvideo" },
          }
    );
    prismaMock.credential.findMany.mockResolvedValue([]);
    prismaMock.eventType.findMany.mockResolvedValue([]);
    getUserAdminTeams.mockResolvedValue({ teams: [{ team: { id: 9 } }] });
  });

  it("refuses to remove a team's connection for someone who does not run the team", async () => {
    getUserAdminTeams.mockResolvedValue({ teams: [{ team: { id: 10 } }] });

    await expect(remove(9)).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(prismaMock.credential.delete).not.toHaveBeenCalled();
    expect(revokeOAuthToken).not.toHaveBeenCalled();
  });

  it("removes it for an admin or owner of the team", async () => {
    await remove(9);

    expect(prismaMock.credential.delete).toHaveBeenCalledWith({ where: { id: 7 } });
    expect(revokeOAuthToken).toHaveBeenCalled();
  });

  it("does not look at teams for a personal connection", async () => {
    await remove();

    expect(getUserAdminTeams).not.toHaveBeenCalled();
    expect(prismaMock.credential.findFirst.mock.calls[0][0].where).toEqual({ id: 7, userId: 1 });
  });
});
