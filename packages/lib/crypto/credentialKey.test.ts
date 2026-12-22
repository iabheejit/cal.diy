// @vitest-environment node
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkCredentialKeyring,
  ENCRYPTED_CREDENTIAL_TYPES,
  isEncryptedCredentialType,
  readCredentialKey,
  toStoredCredentialKey,
} from "./credentialKey";
import { encryptSecret } from "./keyring";

const logError = vi.hoisted(() => vi.fn());
vi.mock("@calcom/lib/logger", () => ({
  default: { getSubLogger: () => ({ error: logError }) },
}));

const PREFIX = "CALCOM_KEYRING_CREDENTIALS_";
const K1 = Buffer.alloc(32, 1).toString("base64");
const K2 = Buffer.alloc(32, 2).toString("base64");
const SENTINEL = "sentinel-token-value";
const token = { access_token: SENTINEL, refresh_token: `${SENTINEL}-refresh` };

function setKeyring(vars: Record<string, string>) {
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(`${PREFIX}${name}`, value);
}

function encrypted(type = "google_calendar", key: object = token) {
  setKeyring({ K1, CURRENT: "K1" });
  return { id: 7, type, ...toStoredCredentialKey({ type, key }) };
}

function errorFrom(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    if (error instanceof Error) return error;
  }
  throw new Error("Expected an error");
}

beforeEach(() => {
  logError.mockClear();
  for (const name of Object.keys(process.env)) {
    if (name.startsWith(PREFIX)) vi.stubEnv(name, undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isEncryptedCredentialType", () => {
  it("lists exactly Google, Zoho and Zoom", () => {
    expect(ENCRYPTED_CREDENTIAL_TYPES).toEqual(["google_calendar", "zoho_calendar", "zoom_video"]);
    expect(isEncryptedCredentialType("zoom_video")).toBe(true);
    expect(isEncryptedCredentialType("office365_calendar")).toBe(false);
  });
});

describe("toStoredCredentialKey", () => {
  it("keeps the key of an unlisted type", () => {
    setKeyring({ K1, CURRENT: "K1" });
    expect(toStoredCredentialKey({ type: "salesforce_other_calendar", key: token })).toEqual({
      key: token,
      encryptedKey: null,
    });
  });

  it("keeps an empty key", () => {
    setKeyring({ K1, CURRENT: "K1" });
    expect(toStoredCredentialKey({ type: "google_calendar", key: {} })).toEqual({
      key: {},
      encryptedKey: null,
    });
  });

  it.each(ENCRYPTED_CREDENTIAL_TYPES)("keeps the %s key while CURRENT is unset", (type) => {
    setKeyring({ K1 });
    expect(toStoredCredentialKey({ type, key: token })).toEqual({ key: token, encryptedKey: null });
  });

  it.each(ENCRYPTED_CREDENTIAL_TYPES)("empties and encrypts the %s key", (type) => {
    const stored = encrypted(type);

    expect(stored.key).toEqual({});
    expect(JSON.parse(stored.encryptedKey ?? "")).toMatchObject({ v: 1, ring: "CREDENTIALS", kid: "K1" });
    expect(JSON.stringify(stored)).not.toContain(SENTINEL);
  });

  it.each([
    ["missing", {}],
    ["malformed", { K1: "c2hvcnQ" }],
  ])("throws instead of storing plaintext when the current key is %s", (_, keys) => {
    setKeyring({ ...keys, CURRENT: "K1" });
    const error = errorFrom(() => toStoredCredentialKey({ type: "google_calendar", key: token }));
    expect(error.message).not.toContain(SENTINEL);
  });
});

describe("readCredentialKey", () => {
  it("returns the key of an unlisted type as it is", () => {
    expect(readCredentialKey({ type: "caldav_calendar", key: {}, encryptedKey: "x" })).toEqual({});
  });

  it("prefers a non-empty key over an older envelope", () => {
    const stored = encrypted();
    const newer = { access_token: "newer" };
    expect(readCredentialKey({ ...stored, key: newer })).toEqual(newer);
  });

  it("returns a legacy plaintext key", () => {
    expect(readCredentialKey({ type: "zoom_video", key: token, encryptedKey: null })).toEqual(token);
  });

  it.each(ENCRYPTED_CREDENTIAL_TYPES)("decrypts %s with CURRENT unset", (type) => {
    const stored = encrypted(type);
    vi.stubEnv(`${PREFIX}CURRENT`, undefined);
    expect(readCredentialKey(stored)).toEqual(token);
    expect(logError).not.toHaveBeenCalled();
  });

  it("reads rows written under an older key id after CURRENT moves on", () => {
    const first = encrypted();
    setKeyring({ K2, CURRENT: "K2" });
    const second = toStoredCredentialKey({ type: "google_calendar", key: token });

    expect(JSON.parse(second.encryptedKey ?? "").kid).toBe("K2");
    expect(readCredentialKey(first)).toEqual(token);
    expect(readCredentialKey({ ...first, ...second })).toEqual(token);
  });

  it.each([
    ["the type differs", () => ({ ...encrypted(), type: "zoom_video" }), "decryption failed"],
    [
      "the key is wrong",
      () => {
        const stored = encrypted();
        setKeyring({ K1: K2 });
        return stored;
      },
      "decryption failed",
    ],
    [
      "the key is absent",
      () => {
        const stored = encrypted();
        vi.stubEnv(`${PREFIX}K1`, undefined);
        return stored;
      },
      "key K1 is missing or malformed",
    ],
    [
      "encryptedKey was not selected",
      () => ({ ...encrypted(), encryptedKey: undefined }),
      "no encrypted key",
    ],
    ["encryptedKey is null", () => ({ ...encrypted(), encryptedKey: null }), "no encrypted key"],
    ["the envelope is not JSON", () => ({ ...encrypted(), encryptedKey: SENTINEL }), "envelope is not JSON"],
    [
      "the envelope is another shape",
      () => ({ ...encrypted(), encryptedKey: "null" }),
      "not a credentials envelope",
    ],
    [
      "the plaintext is not JSON",
      () => {
        setKeyring({ K1, CURRENT: "K1" });
        const envelope = encryptSecret({
          ring: "CREDENTIALS",
          plaintext: SENTINEL,
          aad: { type: "google_calendar" },
        });
        return { id: 7, type: "google_calendar", key: {}, encryptedKey: JSON.stringify(envelope) };
      },
      "decryption failed",
    ],
  ])("throws and logs without secrets when %s", (_, arrange, reason) => {
    const credential = arrange();
    const error = errorFrom(() => readCredentialKey(credential));

    expect(error.message).toContain(reason);
    expect(logError).toHaveBeenCalledWith("Unable to read credential key", {
      credentialId: 7,
      type: credential.type,
      reason: expect.stringContaining(reason),
    });
    const output = `${error.message} ${JSON.stringify(logError.mock.calls)}`;
    expect(output).not.toContain(SENTINEL);
    expect(output).not.toContain(K1);
  });

  it("throws rather than returning a decrypted empty key", () => {
    setKeyring({ K1, CURRENT: "K1" });
    const envelope = encryptSecret({ ring: "CREDENTIALS", plaintext: "{}", aad: { type: "zoom_video" } });
    const credential = { type: "zoom_video", key: {}, encryptedKey: JSON.stringify(envelope) };
    expect(() => readCredentialKey(credential)).toThrow("decrypted key is empty");
  });
});

describe("checkCredentialKeyring", () => {
  it("is off with no variables", () => {
    expect(checkCredentialKeyring()).toEqual({ mode: "off", currentKid: null, kids: [] });
  });

  it("is read-only with keys and no CURRENT", () => {
    setKeyring({ K2, K1 });
    expect(checkCredentialKeyring()).toEqual({ mode: "read-only", currentKid: null, kids: ["K1", "K2"] });
  });

  it("is encrypting with CURRENT, and returns ids only", () => {
    setKeyring({ K1, CURRENT: "K1" });
    const result = checkCredentialKeyring();
    expect(result).toEqual({ mode: "encrypting", currentKid: "K1", kids: ["K1"] });
    expect(JSON.stringify(result)).not.toContain(K1);
  });

  it.each([
    ["a key is malformed and CURRENT is unset", { K1, K2: "c2hvcnQ" }, `${PREFIX}K2`],
    ["CURRENT names a missing key", { K1, CURRENT: "K2" }, `${PREFIX}CURRENT`],
    ["CURRENT is lower case", { K1, CURRENT: "k1" }, `${PREFIX}CURRENT`],
    ["a key id is lower case", { k3: K1 }, `${PREFIX}k3`],
    ["a key id has a hyphen", { "K1-2026": K1, CURRENT: "K1-2026" }, `${PREFIX}K1-2026`],
    ["a key id is longer than 32 characters", { ["K".repeat(33)]: K1 }, `${PREFIX}${"K".repeat(33)}`],
    ["a key was pasted into CURRENT", { CURRENT: K2 }, `${PREFIX}CURRENT`],
  ])("throws when %s", (_, vars, variable) => {
    setKeyring(vars);
    const error = errorFrom(() => checkCredentialKeyring());

    expect(error.message).toContain(variable);
    for (const secret of [K1, K2, "c2hvcnQ"]) expect(error.message).not.toContain(secret);
  });
});
