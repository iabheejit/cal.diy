import { getCalendar } from "@calcom/app-store/_utils/getCalendar";
import { toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handleDeleteCredential from "./handleDeleteCredential";

const { prismaMock, listCalendars } = vi.hoisted(() => ({
  prismaMock: {
    credential: { findFirst: vi.fn(), findMany: vi.fn(), delete: vi.fn() },
    destinationCalendar: { findMany: vi.fn(), findFirst: vi.fn() },
    eventType: { findMany: vi.fn() },
    selectedCalendar: { findMany: vi.fn(), findFirst: vi.fn(), deleteMany: vi.fn() },
  },
  listCalendars: vi.fn(),
}));

vi.mock("@calcom/prisma", () => ({ prisma: prismaMock, default: prismaMock, bookingMinimalSelect: {} }));
vi.mock("@calcom/app-store/_utils/getCalendar", () => ({
  getCalendar: vi.fn(),
}));

const fetchMock = vi.fn();
const credential = {
  id: 7,
  type: "google_calendar",
  key: { refresh_token: "refresh-1" },
  appId: "google-calendar",
  userId: 1,
  teamId: null,
  user: { email: "host@example.com" },
  app: { slug: "google-calendar", categories: ["calendar"], dirName: "googlecalendar" },
};

const remove = () => handleDeleteCredential({ userId: 1, userMetadata: {}, credentialId: 7 });

describe("handleDeleteCredential token revocation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    // The lookup by type is the shared grant check asking for another connection
    prismaMock.credential.findFirst.mockImplementation(async ({ where }) => (where.type ? null : credential));
    prismaMock.credential.findMany.mockResolvedValue([]);
    prismaMock.credential.delete.mockResolvedValue(credential);
    prismaMock.eventType.findMany.mockResolvedValue([]);
    prismaMock.selectedCalendar.findMany.mockResolvedValue([]);
    prismaMock.destinationCalendar.findMany.mockResolvedValue([]);
    listCalendars.mockResolvedValue([]);
    vi.mocked(getCalendar).mockResolvedValue({ listCalendars } as never);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("revokes only after the row is deleted", async () => {
    await remove();

    expect(fetchMock).toHaveBeenCalledWith("https://oauth2.googleapis.com/revoke", expect.anything());
    expect(prismaMock.credential.delete.mock.invocationCallOrder[0]).toBeLessThan(
      fetchMock.mock.invocationCallOrder[0]
    );
  });

  const storeEncrypted = () => {
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_K1", Buffer.alloc(32, 1).toString("base64"));
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_CURRENT", "K1");
    const stored = {
      ...credential,
      ...toStoredCredentialKey({ type: credential.type, key: { refresh_token: "refresh-encrypted" } }),
    };
    prismaMock.credential.findFirst.mockImplementation(async ({ where }) => (where.type ? null : stored));
  };

  it("sends the decrypted token of an encrypted connection", async () => {
    storeEncrypted();

    await remove();

    expect(String(fetchMock.mock.calls[0][1].body)).toBe("token=refresh-encrypted");
  });

  it("removes an encrypted connection when the key is wrong", async () => {
    storeEncrypted();
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_K1", Buffer.alloc(32, 2).toString("base64"));

    await expect(remove()).resolves.toBeUndefined();

    expect(prismaMock.credential.delete).toHaveBeenCalledWith({ where: { id: 7 } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not revoke when the delete fails", async () => {
    prismaMock.credential.delete.mockRejectedValue(new Error("db down"));

    await expect(remove()).rejects.toThrow("db down");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["returns 500", () => fetchMock.mockResolvedValue(new Response("", { status: 500 }))],
    ["rejects", () => fetchMock.mockRejectedValue(new Error("network"))],
  ])("removes the row when the provider %s", async (_name, arrange) => {
    arrange();

    await expect(remove()).resolves.toBeUndefined();
    expect(prismaMock.credential.delete).toHaveBeenCalledWith({ where: { id: 7 } });
  });

  it("removes the row and finishes when the provider hangs", async () => {
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), ms);
      return controller.signal;
    });
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        })
    );
    vi.useFakeTimers();

    const removal = remove();
    await vi.advanceTimersByTimeAsync(5000);

    await expect(removal).resolves.toBeUndefined();
    expect(prismaMock.credential.delete).toHaveBeenCalled();
  });

  it("keeps a shared Google grant, reading it before the selected calendars are removed", async () => {
    prismaMock.selectedCalendar.findMany.mockResolvedValue([{ externalId: "host@example.com" }]);
    prismaMock.selectedCalendar.findFirst.mockResolvedValue({ id: "other" });

    await remove();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(prismaMock.selectedCalendar.findMany.mock.invocationCallOrder[0]).toBeLessThan(
      prismaMock.selectedCalendar.deleteMany.mock.invocationCallOrder[0]
    );
  });

  describe("selected calendars that name no connection", () => {
    const unowned = {
      userId: 1,
      integration: "google_calendar",
      credentialId: null,
      delegationCredentialId: null,
    };
    const remaining = { ...credential, id: 8, invalid: false };

    beforeEach(() => {
      prismaMock.selectedCalendar.findFirst.mockResolvedValue({ id: "unowned" });
    });

    it("are removed with the last connection, leaving delegated ones", async () => {
      await remove();

      expect(prismaMock.selectedCalendar.deleteMany.mock.calls).toEqual([[{ where: unowned }]]);
    });

    it("are kept only while a remaining connection lists them", async () => {
      prismaMock.credential.findMany.mockResolvedValue([remaining]);
      listCalendars.mockResolvedValue([{ externalId: "still-read" }]);

      await remove();

      expect(prismaMock.credential.findMany.mock.calls[0][0].where).toMatchObject({
        id: { not: 7 },
        type: "google_calendar",
      });
      expect(prismaMock.selectedCalendar.deleteMany.mock.calls).toEqual([
        [{ where: { ...unowned, externalId: { notIn: ["still-read"] } } }],
      ]);
    });

    it.each([
      [
        "is broken",
        () => prismaMock.credential.findMany.mockResolvedValue([{ ...remaining, invalid: true }]),
      ],
      ["cannot be listed", () => listCalendars.mockRejectedValue(new Error("down"))],
    ])("are kept when a remaining connection %s", async (_name, arrange) => {
      prismaMock.credential.findMany.mockResolvedValue([remaining]);
      arrange();

      await remove();

      expect(prismaMock.selectedCalendar.deleteMany).not.toHaveBeenCalled();
      expect(prismaMock.credential.delete).toHaveBeenCalled();
    });
  });

  it("only reads the user's own event types for a personal connection", async () => {
    await remove();

    expect(prismaMock.eventType.findMany.mock.calls[0][0].where.OR).toEqual([{ userId: 1 }]);
  });

  it("removes the row when Zoho never answers while a remaining connection is listed", async () => {
    const { default: buildZoho } = await import("@calcom/app-store/zohocalendar/lib/CalendarService");
    const zoho = {
      ...credential,
      type: "zoho_calendar",
      appId: "zohocalendar",
      key: {
        access_token: "access",
        refresh_token: "refresh",
        expires_in: Math.round(Date.now() / 1000) + 3600,
        server_location: "com",
      },
      app: { slug: "zohocalendar", categories: ["calendar"], dirName: "zohocalendar" },
    };
    prismaMock.credential.findFirst.mockImplementation(async ({ where }) => (where.type ? null : zoho));
    prismaMock.credential.findMany.mockResolvedValue([{ ...zoho, id: 8, invalid: false }]);
    prismaMock.selectedCalendar.findFirst.mockResolvedValue({ id: "unowned" });
    vi.mocked(getCalendar).mockResolvedValue(buildZoho(zoho as never));
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), ms);
      return controller.signal;
    });
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        })
    );
    vi.useFakeTimers();

    const removal = remove();
    await vi.advanceTimersByTimeAsync(20_000);

    await expect(removal).resolves.toBeUndefined();
    expect(prismaMock.credential.delete).toHaveBeenCalled();
  });
});
