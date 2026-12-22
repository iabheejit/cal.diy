import { deleteStripeCustomer } from "@calcom/app-store/stripepayment/lib/customer";
import { verifyPassword } from "@calcom/features/auth/lib/verifyPassword";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userAdminRouter } from "../users/_router";
import { deleteMeHandler } from "./deleteMe.handler";
import { deleteMeWithoutPasswordHandler } from "./deleteMeWithoutPassword.handler";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { findUnique: vi.fn(), delete: vi.fn() },
    credential: { findMany: vi.fn(), findFirst: vi.fn() },
    destinationCalendar: { findMany: vi.fn() },
    selectedCalendar: { findMany: vi.fn() },
  },
}));

vi.mock("@calcom/prisma", () => ({ prisma: prismaMock, default: prismaMock }));
vi.mock("@calcom/app-store/stripepayment/lib/customer", () => ({
  deleteStripeCustomer: vi.fn().mockResolvedValue(null),
}));
vi.mock("@calcom/features/auth/lib/verifyPassword", () => ({ verifyPassword: vi.fn() }));
vi.mock("@calcom/trpc/server/procedures/authedProcedure", async () => {
  const { procedure } = await import("@calcom/trpc/server/trpc");
  return { authedAdminProcedure: procedure };
});

const fetchMock = vi.fn();
const user = {
  id: 5,
  email: "host@example.com",
  metadata: {},
  identityProvider: "CAL",
  twoFactorEnabled: false,
  password: { hash: "hash" },
};

const paths: [string, () => Promise<unknown>][] = [
  [
    "deleteMe",
    () =>
      deleteMeHandler({
        ctx: { user: { email: user.email, role: "USER" } },
        input: { password: "Passw0rd-long-enough" },
      } as unknown as Parameters<typeof deleteMeHandler>[0]),
  ],
  [
    "deleteMeWithoutPassword",
    () => {
      prismaMock.user.findUnique.mockResolvedValue({ ...user, identityProvider: "GOOGLE" });
      return deleteMeWithoutPasswordHandler({
        ctx: { user: { id: user.id, email: user.email } },
      } as unknown as Parameters<typeof deleteMeWithoutPasswordHandler>[0]);
    },
  ],
  [
    "admin delete",
    () =>
      userAdminRouter
        .createCaller({ prisma: prismaMock, user: { id: 1, role: "ADMIN" } } as unknown as Parameters<
          typeof userAdminRouter.createCaller
        >[0])
        .delete({ userId: user.id }),
  ],
];

describe.each(paths)("account deletion through %s", (_name, deleteAccount) => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    vi.mocked(deleteStripeCustomer).mockResolvedValue(null);
    vi.mocked(verifyPassword).mockResolvedValue(true);
    prismaMock.user.findUnique.mockResolvedValue(user);
    prismaMock.selectedCalendar.findMany.mockResolvedValue([]);
    prismaMock.destinationCalendar.findMany.mockResolvedValue([]);
    prismaMock.credential.findMany.mockResolvedValue([
      { id: 1, userId: user.id, type: "google_calendar", key: { refresh_token: "g" } },
      { id: 2, userId: user.id, type: "zoho_calendar", key: { refresh_token: "z", server_location: "in" } },
    ]);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("deletes the user and then revokes their tokens", async () => {
    await deleteAccount();

    expect(prismaMock.user.delete).toHaveBeenCalledWith({ where: { id: user.id } });
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual([
      "https://accounts.zoho.in/oauth/v2/token/revoke",
      "https://oauth2.googleapis.com/revoke",
    ]);
    expect(prismaMock.user.delete.mock.invocationCallOrder[0]).toBeLessThan(
      fetchMock.mock.invocationCallOrder[0]
    );
  });

  it("does not revoke when the delete fails", async () => {
    prismaMock.user.delete.mockRejectedValue(new Error("db down"));

    await expect(deleteAccount()).rejects.toThrow("db down");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
