// @vitest-environment node
import process from "node:process";
import { readCredentialKey } from "@calcom/lib/crypto/credentialKey";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../route";

const keys = vi.hoisted(() => ({ access_token: "sentinel-access", refresh_token: "sentinel-refresh" }));

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  app: { findUnique: vi.fn() },
  credential: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
}));

vi.mock("@calcom/prisma", () => ({ default: prismaMock, prisma: prismaMock }));
vi.mock("@calcom/lib/constants", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@calcom/lib/constants")>()),
  APP_CREDENTIAL_SHARING_ENABLED: true,
  CREDENTIAL_SYNC_SECRET: "sync-secret",
  CREDENTIAL_SYNC_SECRET_HEADER_NAME: "calcom-credential-sync-secret",
}));
vi.mock("@calcom/lib/crypto", () => ({ symmetricDecrypt: () => JSON.stringify(keys) }));
vi.mock("@calcom/app-store/appStoreMetaData", () => ({
  appStoreMetadata: {
    zoomvideo: { slug: "zoom", type: "zoom_video" },
    office365calendar: { slug: "office365-calendar", type: "office365_calendar" },
  },
}));

const PREFIX = "CALCOM_KEYRING_CREDENTIALS_";

function send() {
  const request = new NextRequest("http://localhost/api/webhook/app-credential", {
    method: "POST",
    headers: { "calcom-credential-sync-secret": "sync-secret" },
    body: JSON.stringify({ userId: 1, appSlug: "zoom", keys: "encrypted-by-sender" }),
  });
  return POST(request, { params: Promise.resolve({}) });
}

function useApp(dirName: string) {
  prismaMock.app.findUnique.mockResolvedValue({ dirName });
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const name of Object.keys(process.env)) {
    if (name.startsWith(PREFIX)) vi.stubEnv(name, undefined);
  }
  vi.stubEnv(`${PREFIX}K1`, Buffer.alloc(32, 1).toString("base64"));
  vi.stubEnv(`${PREFIX}CURRENT`, "K1");
  prismaMock.user.findUnique.mockResolvedValue({ id: 1 });
  useApp("zoomvideo");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function expectEncryptedZoomKey(data: unknown) {
  const stored = data as { key: unknown; encryptedKey: string };
  expect(stored.key).toEqual({});
  expect(JSON.stringify(stored)).not.toContain("sentinel");
  expect(readCredentialKey({ type: "zoom_video", ...stored })).toEqual(keys);
}

describe("app credential webhook", () => {
  it("creates an encrypted credential", async () => {
    prismaMock.credential.findFirst.mockResolvedValue(null);

    const response = await send();

    expect(response.status).toBe(200);
    expectEncryptedZoomKey(prismaMock.credential.create.mock.calls[0][0].data);
  });

  it("updates using the stored row's type", async () => {
    useApp("office365calendar");
    prismaMock.credential.findFirst.mockResolvedValue({ id: 5, type: "zoom_video" });

    const response = await send();

    expect(response.status).toBe(200);
    expectEncryptedZoomKey(prismaMock.credential.update.mock.calls[0][0].data);
  });

  it("clears the envelope when writing plaintext", async () => {
    vi.stubEnv(`${PREFIX}CURRENT`, undefined);
    prismaMock.credential.findFirst.mockResolvedValue({ id: 5, type: "zoom_video" });

    await send();

    expect(prismaMock.credential.update).toHaveBeenCalledWith({
      where: { id: 5 },
      data: { key: keys, encryptedKey: null },
    });
  });
});
