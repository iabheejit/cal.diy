// @vitest-environment node
import process from "node:process";
import { readCredentialKey } from "@calcom/lib/crypto/credentialKey";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCredentialCreateData } from "./CredentialDataService";

const PREFIX = "CALCOM_KEYRING_CREDENTIALS_";
const K1 = Buffer.alloc(32, 1).toString("base64");
const key = { access_token: "sentinel-access", refresh_token: "sentinel-refresh" };
const data = { type: "google_calendar", key, userId: 1, appId: "google-calendar" };

beforeEach(() => {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith(PREFIX)) vi.stubEnv(name, undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("buildCredentialCreateData", () => {
  it("keeps the key as given when no key is current", () => {
    vi.stubEnv(`${PREFIX}K1`, K1);

    expect(buildCredentialCreateData(data)).toEqual({ ...data, encryptedKey: null });
  });

  it("stores only the envelope when encrypting", () => {
    vi.stubEnv(`${PREFIX}K1`, K1);
    vi.stubEnv(`${PREFIX}CURRENT`, "K1");

    const built = buildCredentialCreateData(data);

    expect(built.key).toEqual({});
    expect(JSON.stringify(built)).not.toContain("sentinel");
    expect(readCredentialKey(built)).toEqual(key);
  });

  it("leaves other types readable with the keyring on", () => {
    vi.stubEnv(`${PREFIX}K1`, K1);
    vi.stubEnv(`${PREFIX}CURRENT`, "K1");
    const office = { ...data, type: "office365_calendar", appId: "office365-calendar" };

    expect(buildCredentialCreateData(office)).toEqual({ ...office, encryptedKey: null });
  });

  it("throws instead of saving plaintext when the current key is missing", () => {
    vi.stubEnv(`${PREFIX}CURRENT`, "K1");

    expect(() => buildCredentialCreateData(data)).toThrow();
  });
});
