import { toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteUser } from "./deleteUser";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    credential: { findMany: vi.fn(), findFirst: vi.fn() },
    selectedCalendar: { findMany: vi.fn(), findFirst: vi.fn() },
    destinationCalendar: { findMany: vi.fn(), findFirst: vi.fn() },
    user: { delete: vi.fn() },
  },
}));

vi.mock("@calcom/prisma", () => ({ prisma: prismaMock, default: prismaMock }));
vi.mock("@calcom/app-store/stripepayment/lib/customer", () => ({
  deleteStripeCustomer: vi.fn().mockResolvedValue(undefined),
}));

const fetchMock = vi.fn();
const user = { id: 1, email: "host@example.com", metadata: null };
const useKey = (byte: number) =>
  vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_K1", Buffer.alloc(32, byte).toString("base64"));

// Returns only the selected columns, so a column left out of the query is missing here too
const storeEncrypted = () => {
  useKey(1);
  vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_CURRENT", "K1");
  const row: Record<string, unknown> = {
    id: 7,
    userId: 1,
    type: "google_calendar",
    ...toStoredCredentialKey({ type: "google_calendar", key: { refresh_token: "refresh-encrypted" } }),
  };
  prismaMock.credential.findMany.mockImplementation(async ({ select }: { select: object }) => [
    Object.fromEntries(Object.keys(select).map((column) => [column, row[column]])),
  ]);
};

describe("deleteUser with an encrypted connection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    prismaMock.selectedCalendar.findMany.mockResolvedValue([]);
    prismaMock.destinationCalendar.findMany.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends the decrypted token to the provider", async () => {
    storeEncrypted();

    await deleteUser(user);

    expect(fetchMock.mock.calls[0][0]).toBe("https://oauth2.googleapis.com/revoke");
    expect(String(fetchMock.mock.calls[0][1].body)).toBe("token=refresh-encrypted");
  });

  it("still deletes the user when the key is wrong", async () => {
    storeEncrypted();
    useKey(2);

    await expect(deleteUser(user)).resolves.toBeUndefined();

    expect(prismaMock.user.delete).toHaveBeenCalledWith({ where: { id: 1 } });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
