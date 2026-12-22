import prismaMock from "@calcom/testing/lib/__mocks__/prisma";
import { readCredentialKey } from "@calcom/lib/crypto/credentialKey";
import type { CredentialPayload } from "@calcom/types/Credential";
import type { NextApiRequest } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { throwIfNotHaveAdminAccessToTeam } from "../throwIfNotHaveAdminAccessToTeam";
import createOAuthAppCredential from "./createOAuthAppCredential";
import { decodeOAuthState } from "./decodeOAuthState";
import { markTokenAsExpired } from "./markTokenAsExpired";
import { updateTokenObjectInDb } from "./updateTokenObject";

vi.mock("../throwIfNotHaveAdminAccessToTeam", () => ({ throwIfNotHaveAdminAccessToTeam: vi.fn() }));
vi.mock("./decodeOAuthState", () => ({ decodeOAuthState: vi.fn() }));

const token = (name: string) => ({
  access_token: `SENTINEL_${name}`,
  refresh_token: "SENTINEL_REFRESH",
  expiry_date: Date.now() + 3600 * 1000,
});

const request = { session: { user: { id: 1 } }, query: {} } as unknown as NextApiRequest;

const rows = () => prismaMock.credential.findMany();

const expectEncrypted = async (accessToken: string) => {
  const [row] = await rows();
  expect(row.key).toEqual({});
  expect(JSON.stringify(row)).not.toContain("SENTINEL");
  expect(readCredentialKey(row)).toMatchObject({ access_token: accessToken });
};

describe("OAuth token writes with encryption on", () => {
  beforeEach(() => {
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_K1", Buffer.alloc(32, 1).toString("base64"));
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_CURRENT", "K1");
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    "google_calendar",
    "zoho_calendar",
    "zoom_video",
  ])("encrypts a %s token on connect, refresh and expiry", async (type) => {
    const created = await createOAuthAppCredential({ type, appId: type }, token("FIRST"), request);
    await expectEncrypted("SENTINEL_FIRST");

    await updateTokenObjectInDb({
      authStrategy: "oauth",
      credentialId: created.id,
      credentialType: type,
      tokenObject: token("SECOND"),
    });
    await expectEncrypted("SENTINEL_SECOND");

    const [row] = await rows();
    await markTokenAsExpired(row as unknown as CredentialPayload);
    await expectEncrypted("SENTINEL_SECOND");
    const [expired] = await rows();
    expect(readCredentialKey(expired)).toMatchObject({ expiry_date: expect.any(Number) });
    expect((readCredentialKey(expired) as { expiry_date: number }).expiry_date).toBeLessThan(Date.now());
  });

  it("encrypts the token of a team connection", async () => {
    const teamRequest = { session: { user: { id: 1 } }, query: {} } as unknown as NextApiRequest;
    vi.mocked(decodeOAuthState).mockReturnValueOnce({ teamId: 5 } as ReturnType<typeof decodeOAuthState>);

    await createOAuthAppCredential({ type: "zoom_video", appId: "zoom" }, token("TEAM"), teamRequest);

    expect(throwIfNotHaveAdminAccessToTeam).toHaveBeenCalledWith({ teamId: 5, userId: 1 });
    expect((await rows())[0].teamId).toBe(5);
    await expectEncrypted("SENTINEL_TEAM");
  });

  it("encrypts a delegation token on create and on update, only for the matching type", async () => {
    await prismaMock.credential.create({
      data: { id: 90, type: "other_app", userId: 1, delegationCredentialId: "d", key: { kept: true } },
    });
    const save = (name: string) =>
      updateTokenObjectInDb({
        authStrategy: "jwt",
        userId: 1,
        delegatedToId: "d",
        credentialType: "google_calendar",
        appId: "google-calendar",
        tokenObject: token(name),
      });

    await save("FIRST");
    await save("SECOND");

    const all = await rows();
    expect(all).toHaveLength(2);
    expect(all.find((row) => row.id === 90)?.key).toEqual({ kept: true });
    const delegated = all.find((row) => row.id !== 90);
    expect(delegated?.key).toEqual({});
    expect(delegated && readCredentialKey(delegated)).toMatchObject({ access_token: "SENTINEL_SECOND" });
  });

  it("leaves another app's token as it is", async () => {
    await createOAuthAppCredential({ type: "webex_video", appId: "webex" }, token("PLAIN"), request);

    const [row] = await rows();
    expect(row.key).toMatchObject({ access_token: "SENTINEL_PLAIN" });
    expect(row.encryptedKey).toBeNull();
  });

  it("writes plaintext and clears the envelope once encryption is switched off", async () => {
    const created = await createOAuthAppCredential(
      { type: "zoom_video", appId: "zoom" },
      token("FIRST"),
      request
    );
    vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_CURRENT", "");

    await updateTokenObjectInDb({
      authStrategy: "oauth",
      credentialId: created.id,
      credentialType: "zoom_video",
      tokenObject: token("SECOND"),
    });

    const [row] = await rows();
    expect(row.key).toMatchObject({ access_token: "SENTINEL_SECOND" });
    expect(row.encryptedKey).toBeNull();
  });
});
