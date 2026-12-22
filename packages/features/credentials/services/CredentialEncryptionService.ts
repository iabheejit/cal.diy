import type {
  CredentialEncryptionRepository,
  StoredCredentialRow,
} from "@calcom/features/credentials/repositories/CredentialEncryptionRepository";
import {
  checkCredentialKeyring,
  ENCRYPTED_CREDENTIAL_TYPES,
  KEY_ID_PATTERN,
  readCredentialKey,
} from "@calcom/lib/crypto/credentialKey";
import { decryptSecret, encryptSecret } from "@calcom/lib/crypto/keyring";
import { ErrorCode } from "@calcom/lib/errorCodes";
import { ErrorWithCode } from "@calcom/lib/errors";

export type CredentialEncryptionReport = { ok: boolean; lines: string[] };

type Repository = Pick<
  CredentialEncryptionRepository,
  "findManyByTypes" | "findById" | "updateWhereKeyUnchanged" | "updateWhereKeyAndEncryptedKeyUnchanged"
>;

type RowState =
  | { name: "plaintext" }
  | { name: "empty" }
  | { name: "encrypted"; kid: string; plaintext: string }
  | { name: "unreadable"; kid: string; error: string };

/** Resolves to false when the row no longer holds what was read */
type Change = () => Promise<boolean>;

type Mode = "encrypt" | "decrypt" | "rotate";

const EMPTY_KEY = "{}";

const VERBS: Record<Mode, { done: string; pending: string }> = {
  encrypt: { done: "encrypted", pending: "would encrypt" },
  decrypt: { done: "decrypted", pending: "would decrypt" },
  rotate: { done: "rotated", pending: "would rotate" },
};

// Never the message or the object: database errors can include the values of the query
function errorName(error: unknown): string {
  return error instanceof Error ? error.constructor.name : "UnknownError";
}

function describe(row: StoredCredentialRow): string {
  return `credential ${row.id} (${row.type})`;
}

function envelopeKid(encryptedKey: string): string {
  try {
    const kid: unknown = JSON.parse(encryptedKey)?.kid;
    // Anything else in this field is not a key id and might be sensitive
    if (typeof kid === "string" && KEY_ID_PATTERN.test(kid.toUpperCase())) return kid.toUpperCase();
  } catch {
    return "unrecognised";
  }
  return "unrecognised";
}

function inspect(row: StoredCredentialRow): RowState {
  // A non-empty key wins over any envelope, as it does for the web app
  if (row.keyText !== EMPTY_KEY && row.keyText !== "null") return { name: "plaintext" };
  if (row.encryptedKey === null) return { name: "empty" };

  const kid = envelopeKid(row.encryptedKey);
  try {
    readCredentialKey({ id: row.id, type: row.type, key: {}, encryptedKey: row.encryptedKey });
    const plaintext = decryptSecret({ envelope: JSON.parse(row.encryptedKey), aad: { type: row.type } });
    return { name: "encrypted", kid, plaintext };
  } catch (error) {
    return { name: "unreadable", kid, error: errorName(error) };
  }
}

function sealKeyText(type: string, keyText: string): string {
  const envelope = encryptSecret({ ring: "CREDENTIALS", plaintext: keyText, aad: { type } });
  const encryptedKey = JSON.stringify(envelope);
  if (decryptSecret({ envelope: JSON.parse(encryptedKey), aad: { type } }) !== keyText) {
    throw new ErrorWithCode(ErrorCode.InternalServerError, "The new envelope does not decrypt to the key");
  }
  return encryptedKey;
}

export class CredentialEncryptionService {
  constructor(private deps: { repository: Repository }) {}

  async status(): Promise<CredentialEncryptionReport> {
    const keyring = this.readKeyring();
    if ("refusal" in keyring) return keyring.refusal;

    const rows = await this.deps.repository.findManyByTypes(ENCRYPTED_CREDENTIAL_TYPES);
    const lines = [keyring.line];
    const problems: string[] = [];

    for (const type of ENCRYPTED_CREDENTIAL_TYPES) {
      let plaintext = 0;
      let unreadable = 0;
      let empty = 0;
      const encrypted = new Map<string, number>();

      for (const row of rows.filter((candidate) => candidate.type === type)) {
        const state = inspect(row);
        if (state.name === "plaintext") plaintext += 1;
        else if (state.name === "empty") empty += 1;
        else if (state.name === "encrypted") encrypted.set(state.kid, (encrypted.get(state.kid) ?? 0) + 1);
        else {
          unreadable += 1;
          problems.push(`unreadable: ${describe(row)}, key id ${state.kid}, ${state.error}`);
        }
      }

      const perKid = Array.from(encrypted)
        .sort()
        .map(([kid, count]) => `encrypted[${kid}]=${count}`);
      lines.push(
        [type, `plaintext=${plaintext}`, ...perKid, `unreadable=${unreadable}`, `empty=${empty}`].join(" ")
      );
    }

    return { ok: problems.length === 0, lines: [...lines, ...problems] };
  }

  async encrypt({ apply }: { apply: boolean }): Promise<CredentialEncryptionReport> {
    return this.runWithCurrentKey("encrypt", apply, (row, state) => {
      if (state.name !== "plaintext") return null;
      const encryptedKey = sealKeyText(row.type, row.keyText);
      return async () =>
        (await this.deps.repository.updateWhereKeyUnchanged({
          id: row.id,
          expectedKeyText: row.keyText,
          data: { keyText: EMPTY_KEY, encryptedKey },
        })) > 0;
    });
  }

  async rotate({ apply }: { apply: boolean }): Promise<CredentialEncryptionReport> {
    return this.runWithCurrentKey("rotate", apply, (row, state, currentKid) => {
      if (state.name !== "encrypted" || state.kid === currentKid || row.keyText !== EMPTY_KEY) return null;
      const encryptedKey = sealKeyText(row.type, state.plaintext);
      return this.replaceUnchanged(row, { keyText: EMPTY_KEY, encryptedKey });
    });
  }

  async decrypt({ apply }: { apply: boolean }): Promise<CredentialEncryptionReport> {
    const keyring = this.readKeyring();
    if ("refusal" in keyring) return keyring.refusal;
    if (keyring.currentKid) {
      return this.refuse(
        keyring.line,
        "unset CALCOM_KEYRING_CREDENTIALS_CURRENT here and on the web app, or it will encrypt again"
      );
    }

    const rows = await this.deps.repository.findManyByTypes(ENCRYPTED_CREDENTIAL_TYPES);
    return this.changeRows("decrypt", apply, keyring.line, rows, (row, state) => {
      if (row.encryptedKey === null) return null;
      if (state.name === "plaintext") {
        return this.replaceUnchanged(row, { keyText: row.keyText, encryptedKey: null });
      }
      if (state.name !== "encrypted") return null;
      return this.replaceUnchanged(row, { keyText: state.plaintext, encryptedKey: null });
    });
  }

  private replaceUnchanged(
    row: StoredCredentialRow,
    data: { keyText: string; encryptedKey: string | null }
  ): Change {
    return async () =>
      (await this.deps.repository.updateWhereKeyAndEncryptedKeyUnchanged({
        id: row.id,
        expectedKeyText: row.keyText,
        expectedEncryptedKey: row.encryptedKey,
        data,
      })) > 0;
  }

  private async runWithCurrentKey(
    mode: Mode,
    apply: boolean,
    plan: (row: StoredCredentialRow, state: RowState, currentKid: string) => Change | null
  ): Promise<CredentialEncryptionReport> {
    const keyring = this.readKeyring();
    if ("refusal" in keyring) return keyring.refusal;
    const { currentKid } = keyring;
    if (!currentKid) return this.refuse(keyring.line, "CALCOM_KEYRING_CREDENTIALS_CURRENT is not set");

    const rows = await this.deps.repository.findManyByTypes(ENCRYPTED_CREDENTIAL_TYPES);
    // Only the web app writes the first such row, which proves that it holds the same key as this process
    const webAppHasKey = rows.some((row) => {
      if (row.encryptedKey === null || envelopeKid(row.encryptedKey) !== currentKid) return false;
      return inspect(row).name === "encrypted";
    });
    if (!webAppHasKey) {
      return this.refuse(
        keyring.line,
        `no saved connection is encrypted with ${currentKid} and readable here. Connect an account or let the web app refresh a token first`
      );
    }

    return this.changeRows(mode, apply, keyring.line, rows, (row, state) => plan(row, state, currentKid));
  }

  private async changeRows(
    mode: Mode,
    apply: boolean,
    keyringLine: string,
    rows: StoredCredentialRow[],
    plan: (row: StoredCredentialRow, state: RowState) => Change | null
  ): Promise<CredentialEncryptionReport> {
    const lines = [keyringLine];
    let changed = 0;
    let failed = 0;

    for (const row of rows) {
      try {
        const outcome = await this.changeRow(row, apply, plan);
        if (outcome.result === "changed") {
          changed += 1;
          lines.push(`${apply ? VERBS[mode].done : VERBS[mode].pending}: ${describe(row)}`);
        } else if (outcome.result === "changed elsewhere") {
          lines.push(`changed by the web app meanwhile, nothing left to do: ${describe(row)}`);
        } else if (outcome.result !== "nothing to do") {
          failed += 1;
          lines.push(`${outcome.result}: ${describe(row)}`);
        }
      } catch (error) {
        failed += 1;
        lines.push(`failed: ${describe(row)}, ${errorName(error)}`);
      }
    }

    lines.push(`${apply ? VERBS[mode].done : VERBS[mode].pending}: ${changed}, failed: ${failed}`);
    if (!apply) lines.push("Dry run, nothing was written. Add --apply to write.");
    return { ok: failed === 0, lines };
  }

  private async changeRow(
    row: StoredCredentialRow,
    apply: boolean,
    plan: (row: StoredCredentialRow, state: RowState) => Change | null
  ): Promise<{ result: string }> {
    let current = row;
    // A write that matches nothing means a token refresh got there first, so look once more
    for (const isRetry of [false, true]) {
      const state = inspect(current);
      if (state.name === "unreadable") return { result: `unreadable with key id ${state.kid}` };

      const change = plan(current, state);
      if (!change) return { result: isRetry ? "changed elsewhere" : "nothing to do" };
      if (!apply || (await change())) return { result: "changed" };

      const reread = await this.deps.repository.findById(current.id);
      if (!reread) return { result: "changed elsewhere" };
      current = reread;
    }
    return { result: "kept changing, run again" };
  }

  private readKeyring():
    | { currentKid: string | null; line: string }
    | { refusal: CredentialEncryptionReport } {
    try {
      const { mode, currentKid, kids } = checkCredentialKeyring();
      return {
        currentKid,
        line: `keyring: mode=${mode} current=${currentKid ?? "-"} keys=${kids.join(",") || "-"}`,
      };
    } catch (error) {
      // These messages name variables only
      const reason = error instanceof ErrorWithCode ? error.message : errorName(error);
      return { refusal: { ok: false, lines: [`refused: ${reason}`] } };
    }
  }

  private refuse(keyringLine: string, reason: string): CredentialEncryptionReport {
    return { ok: false, lines: [keyringLine, `refused: ${reason}`] };
  }
}
