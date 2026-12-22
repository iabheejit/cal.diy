import process from "node:process";
import { ErrorCode } from "@calcom/lib/errorCodes";
import { ErrorWithCode } from "@calcom/lib/errors";
import logger from "@calcom/lib/logger";
import { decryptSecret, encryptSecret, getKeyMaterial } from "./keyring";

const log = logger.getSubLogger({ prefix: ["credentialKey"] });

const KEYRING_PREFIX = "CALCOM_KEYRING_CREDENTIALS_";
// The startup check and the encryption script must accept the same ids, or the script refuses written rows
export const KEY_ID_PATTERN = /^[A-Z0-9_]{1,32}$/;

// Only types whose `key` is never searched or separately encrypted can be listed here
export const ENCRYPTED_CREDENTIAL_TYPES = ["google_calendar", "zoho_calendar", "zoom_video"] as const;

export type EncryptedCredentialType = (typeof ENCRYPTED_CREDENTIAL_TYPES)[number];

export function isEncryptedCredentialType(type: string): type is EncryptedCredentialType {
  return (ENCRYPTED_CREDENTIAL_TYPES as readonly string[]).includes(type);
}

function isEmptyKey(key: unknown): boolean {
  if (key === null || key === undefined) return true;
  return typeof key === "object" && !Array.isArray(key) && Object.keys(key).length === 0;
}

export function toStoredCredentialKey<Key>({ type, key }: { type: string; key: Key }): {
  key: Key | Record<string, never>;
  encryptedKey: string | null;
} {
  if (!isEncryptedCredentialType(type) || isEmptyKey(key) || !process.env[`${KEYRING_PREFIX}CURRENT`]) {
    return { key, encryptedKey: null };
  }

  const envelope = encryptSecret({ ring: "CREDENTIALS", plaintext: JSON.stringify(key), aad: { type } });

  return { key: {}, encryptedKey: JSON.stringify(envelope) };
}

type Envelope = Parameters<typeof decryptSecret>[0]["envelope"];

// Parser and cipher messages can quote their input, so only a fixed reason ever leaves this function
function decryptStoredKey(type: string, encryptedKey: string): { key: unknown } | { reason: string } {
  let envelope: Envelope;
  try {
    envelope = JSON.parse(encryptedKey);
  } catch {
    return { reason: "envelope is not JSON" };
  }
  if (envelope?.ring !== "CREDENTIALS" || typeof envelope.kid !== "string") {
    return { reason: "envelope is not a credentials envelope" };
  }

  try {
    getKeyMaterial("CREDENTIALS", envelope.kid);
  } catch {
    const kid = KEY_ID_PATTERN.test(envelope.kid.toUpperCase()) ? envelope.kid : "unrecognised";
    return { reason: `key ${kid} is missing or malformed` };
  }

  try {
    const key: unknown = JSON.parse(decryptSecret({ envelope, aad: { type } }));
    return isEmptyKey(key) ? { reason: "decrypted key is empty" } : { key };
  } catch {
    return { reason: "decryption failed" };
  }
}

export function readCredentialKey({
  id,
  type,
  key,
  encryptedKey,
}: {
  id?: number;
  type: string;
  key: unknown;
  // Required so that a query which forgets to select it does not type check
  encryptedKey: string | null | undefined;
}): unknown {
  // A non-empty key is newer than any envelope: encrypting writes always empty it
  if (!isEncryptedCredentialType(type) || !isEmptyKey(key)) return key;

  const result =
    typeof encryptedKey === "string"
      ? decryptStoredKey(type, encryptedKey)
      : { reason: "key is empty and there is no encrypted key" };

  if ("key" in result) return result.key;

  log.error("Unable to read credential key", { credentialId: id, type, reason: result.reason });
  throw new ErrorWithCode(
    ErrorCode.InternalServerError,
    `Unable to read the key of ${type} credential ${id ?? "(unsaved)"}: ${result.reason}`
  );
}

export function checkCredentialKeyring(): {
  mode: "off" | "read-only" | "encrypting";
  currentKid: string | null;
  kids: string[];
} {
  const kids = Object.keys(process.env)
    .filter((name) => name.startsWith(KEYRING_PREFIX) && name !== `${KEYRING_PREFIX}CURRENT`)
    .filter((name) => Boolean(process.env[name]))
    .map((name) => name.slice(KEYRING_PREFIX.length))
    .sort();

  for (const kid of kids) {
    // Key lookup upper-cases the id, so a lower-case variable name would never be found
    if (!KEY_ID_PATTERN.test(kid)) {
      throw new ErrorWithCode(
        ErrorCode.InternalServerError,
        `${KEYRING_PREFIX}${kid} must have an upper-case key id of at most 32 letters, digits or underscores`
      );
    }
    try {
      getKeyMaterial("CREDENTIALS", kid);
    } catch {
      throw new ErrorWithCode(ErrorCode.InternalServerError, `${KEYRING_PREFIX}${kid} must be 32 bytes`);
    }
  }

  const currentKid = process.env[`${KEYRING_PREFIX}CURRENT`] || null;

  // The value is not echoed, in case a key was pasted into CURRENT by mistake
  if (currentKid && !kids.includes(currentKid)) {
    throw new ErrorWithCode(
      ErrorCode.InternalServerError,
      `${KEYRING_PREFIX}CURRENT must be the upper-case id of a ${KEYRING_PREFIX}* key that is set`
    );
  }

  let mode: "off" | "read-only" | "encrypting" = "off";
  if (currentKid) mode = "encrypting";
  else if (kids.length > 0) mode = "read-only";

  return { mode, currentKid, kids };
}
