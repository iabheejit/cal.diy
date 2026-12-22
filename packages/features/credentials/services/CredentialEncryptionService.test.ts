// @vitest-environment node
import { randomBytes } from "node:crypto";
import process from "node:process";
import type { StoredCredentialRow } from "@calcom/features/credentials/repositories/CredentialEncryptionRepository";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CredentialEncryptionService } from "./CredentialEncryptionService";

const PREFIX = "CALCOM_KEYRING_CREDENTIALS_";
const SENTINEL = "SENTINEL_TOKEN_VALUE";
const PLAINTEXT = `{"access_token": "${SENTINEL}"}`;

function fakeRepository(rows: StoredCredentialRow[]) {
  const write = vi.fn(async ({ id, data }: { id: number; data: Partial<StoredCredentialRow> }) => {
    Object.assign(rows.find((row) => row.id === id) ?? {}, data);
    return 1;
  });
  return {
    write,
    repository: {
      findManyByTypes: vi.fn(async () => rows.map((row) => ({ ...row }))),
      findById: vi.fn(async (id: number) => rows.find((row) => row.id === id) ?? null),
      updateWhereKeyUnchanged: write,
      updateWhereKeyAndEncryptedKeyUnchanged: write,
    },
  };
}

class PrismaClientKnownRequestError extends Error {}

const plaintextRow = (id = 1): StoredCredentialRow => ({
  id,
  type: "google_calendar",
  keyText: PLAINTEXT,
  encryptedKey: null,
});

describe("CredentialEncryptionService", () => {
  const saved: Record<string, string | undefined> = {};
  const names = ["CURRENT", "K1", "K2"].map((suffix) => `${PREFIX}${suffix}`);

  beforeEach(() => {
    for (const name of names) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
    process.env[`${PREFIX}K1`] = randomBytes(32).toString("base64");
  });

  afterEach(() => {
    for (const name of names) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  async function encryptedRow(id: number): Promise<StoredCredentialRow> {
    const { toStoredCredentialKey } = await import("@calcom/lib/crypto/credentialKey");
    const current = process.env[`${PREFIX}CURRENT`];
    process.env[`${PREFIX}CURRENT`] = "K1";
    const { encryptedKey } = toStoredCredentialKey({
      type: "google_calendar",
      key: { access_token: SENTINEL },
    });
    if (current === undefined) delete process.env[`${PREFIX}CURRENT`];
    else process.env[`${PREFIX}CURRENT`] = current;
    return { id, type: "google_calendar", keyText: "{}", encryptedKey };
  }

  it.each(["encrypt", "rotate"] as const)("refuses to %s while CURRENT is unset", async (mode) => {
    const { repository, write } = fakeRepository([plaintextRow()]);
    const report = await new CredentialEncryptionService({ repository })[mode]({ apply: true });

    expect(report.ok).toBe(false);
    expect(report.lines.join("\n")).toContain("refused: CALCOM_KEYRING_CREDENTIALS_CURRENT is not set");
    expect(write).not.toHaveBeenCalled();
  });

  it.each([
    "encrypt",
    "rotate",
  ] as const)("refuses to %s before the web app has written a row", async (mode) => {
    process.env[`${PREFIX}CURRENT`] = "K1";
    const { repository, write } = fakeRepository([plaintextRow()]);
    const report = await new CredentialEncryptionService({ repository })[mode]({ apply: true });

    expect(report.ok).toBe(false);
    expect(report.lines.join("\n")).toContain("no saved connection is encrypted with K1");
    expect(write).not.toHaveBeenCalled();
  });

  it("does not accept a row written with another key as proof that the web app has this one", async () => {
    const proof = await encryptedRow(2);
    process.env[`${PREFIX}CURRENT`] = "K1";
    process.env[`${PREFIX}K1`] = randomBytes(32).toString("base64");
    const { repository, write } = fakeRepository([plaintextRow(), proof]);
    const report = await new CredentialEncryptionService({ repository }).encrypt({ apply: true });

    expect(report.lines.join("\n")).toContain("refused");
    expect(write).not.toHaveBeenCalled();
  });

  it("refuses to decrypt while CURRENT is set", async () => {
    const row = await encryptedRow(1);
    process.env[`${PREFIX}CURRENT`] = "K1";
    const { repository, write } = fakeRepository([row]);
    const report = await new CredentialEncryptionService({ repository }).decrypt({ apply: true });

    expect(report.ok).toBe(false);
    expect(report.lines.join("\n")).toContain("unset CALCOM_KEYRING_CREDENTIALS_CURRENT");
    expect(write).not.toHaveBeenCalled();
  });

  it("refuses a malformed key and names the variable, not its value", async () => {
    process.env[`${PREFIX}K2`] = "not-a-key";
    const { repository } = fakeRepository([plaintextRow()]);
    const report = await new CredentialEncryptionService({ repository }).status();

    expect(report).toEqual({ ok: false, lines: [`refused: ${PREFIX}K2 must be 32 bytes`] });
    expect(repository.findManyByTypes).not.toHaveBeenCalled();
  });

  it("counts each state and fails when a row is unreadable", async () => {
    const readable = await encryptedRow(2);
    const { repository } = fakeRepository([
      plaintextRow(1),
      readable,
      { id: 3, type: "zoom_video", keyText: "{}", encryptedKey: `{"kid":"${SENTINEL}!"}` },
      { id: 4, type: "zoho_calendar", keyText: "{}", encryptedKey: null },
    ]);
    const report = await new CredentialEncryptionService({ repository }).status();

    expect(report.ok).toBe(false);
    expect(report.lines).toEqual([
      "keyring: mode=read-only current=- keys=K1",
      "google_calendar plaintext=1 encrypted[K1]=1 unreadable=0 empty=0",
      "zoho_calendar plaintext=0 unreadable=0 empty=1",
      "zoom_video plaintext=0 unreadable=1 empty=0",
      "unreadable: credential 3 (zoom_video), key id unrecognised, ErrorWithCode",
    ]);
  });

  it("writes nothing on a dry run", async () => {
    const proof = await encryptedRow(2);
    process.env[`${PREFIX}CURRENT`] = "K1";
    const { repository, write } = fakeRepository([plaintextRow(), proof]);
    const report = await new CredentialEncryptionService({ repository }).encrypt({ apply: false });

    expect(report.ok).toBe(true);
    expect(report.lines).toContain("would encrypt: credential 1 (google_calendar)");
    expect(write).not.toHaveBeenCalled();
  });

  it("reports a database error by its class name only and carries on", async () => {
    const proof = await encryptedRow(3);
    process.env[`${PREFIX}CURRENT`] = "K1";
    const { repository, write } = fakeRepository([plaintextRow(1), plaintextRow(2), proof]);
    write.mockImplementationOnce(async () => {
      throw new PrismaClientKnownRequestError(`invalid input: ${SENTINEL}`);
    });
    const report = await new CredentialEncryptionService({ repository }).encrypt({ apply: true });

    expect(report.ok).toBe(false);
    expect(report.lines).toContain("failed: credential 1 (google_calendar), PrismaClientKnownRequestError");
    expect(report.lines).toContain("encrypted: credential 2 (google_calendar)");
    expect(report.lines.join("\n")).not.toContain(SENTINEL);
  });

  it("gives up on a row that changes under it twice", async () => {
    const proof = await encryptedRow(2);
    process.env[`${PREFIX}CURRENT`] = "K1";
    const { repository, write } = fakeRepository([plaintextRow(), proof]);
    write.mockResolvedValue(0);
    const report = await new CredentialEncryptionService({ repository }).encrypt({ apply: true });

    expect(report.ok).toBe(false);
    expect(write).toHaveBeenCalledTimes(2);
    expect(report.lines).toContain("kept changing, run again: credential 1 (google_calendar)");
  });
});
