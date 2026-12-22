// @vitest-environment node
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import { CredentialEncryptionRepository } from "@calcom/features/credentials/repositories/CredentialEncryptionRepository";
import { readCredentialKey, toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";
import prisma from "@calcom/prisma";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CredentialEncryptionService } from "./CredentialEncryptionService";

const PREFIX = "CALCOM_KEYRING_CREDENTIALS_";
const SENTINEL = "SENTINEL_TOKEN_VALUE";
const KEY_NAMES = ["CURRENT", "K1", "K2"].map((suffix) => `${PREFIX}${suffix}`);

const savedEnv = Object.fromEntries(KEY_NAMES.map((name) => [name, process.env[name]]));
const k1 = randomBytes(32).toString("base64");
const k2 = randomBytes(32).toString("base64");

const createdIds: number[] = [];
const repository = new CredentialEncryptionRepository(prisma);

// The script works on every row of these types, so the test limits it to the rows it made itself
function ownRows(beforeWrite?: (id: number) => Promise<void>) {
  return {
    findManyByTypes: async (types: readonly string[]) =>
      (await repository.findManyByTypes(types)).filter((row) => createdIds.includes(row.id)),
    findById: (id: number) => repository.findById(id),
    updateWhereKeyUnchanged: async (args: Parameters<typeof repository.updateWhereKeyUnchanged>[0]) => {
      await beforeWrite?.(args.id);
      return repository.updateWhereKeyUnchanged(args);
    },
    updateWhereKeyAndEncryptedKeyUnchanged: async (
      args: Parameters<typeof repository.updateWhereKeyAndEncryptedKeyUnchanged>[0]
    ) => {
      await beforeWrite?.(args.id);
      return repository.updateWhereKeyAndEncryptedKeyUnchanged(args);
    },
  };
}

const service = (beforeWrite?: (id: number) => Promise<void>) =>
  new CredentialEncryptionService({ repository: ownRows(beforeWrite) });

async function insert(type: string, keyText: string, encryptedKey: string | null = null) {
  const [{ id }] = await prisma.$queryRaw<{ id: number }[]>`
    INSERT INTO "Credential" ("type", "key", "encryptedKey")
    VALUES (${type}, ${keyText}::jsonb, ${encryptedKey})
    RETURNING "id"`;
  createdIds.push(id);
  return id;
}

async function read(id: number) {
  const row = await repository.findById(id);
  if (!row) throw new Error(`Credential ${id} is gone`);
  return row;
}

async function tokenOf(id: number) {
  const row = await read(id);
  return readCredentialKey({ ...row, key: JSON.parse(row.keyText) });
}

function useKeys(current: "K1" | "K2" | null) {
  process.env[`${PREFIX}K1`] = k1;
  process.env[`${PREFIX}K2`] = k2;
  if (current) process.env[`${PREFIX}CURRENT`] = current;
  else delete process.env[`${PREFIX}CURRENT`];
}

/** What the web app does when it saves a token */
async function webWrite(id: number, accessToken: string) {
  const { type } = await read(id);
  const data = toStoredCredentialKey({ type, key: { access_token: accessToken } });
  await prisma.credential.update({ where: { id }, data });
}

function once(effect: (id: number) => Promise<void>) {
  let done = false;
  return async (id: number) => {
    if (done) return;
    done = true;
    await effect(id);
  };
}

const webRow = () => {
  const data = toStoredCredentialKey({ type: "google_calendar", key: { access_token: "web-row" } });
  return insert("google_calendar", JSON.stringify(data.key), data.encryptedKey);
};

// A number that does not survive JavaScript, to show that the column is copied as text
const BIG_KEY = `{"big": 12345678901234567890, "access_token": "${SENTINEL}"}`;

describe("credential encryption script against Postgres", () => {
  beforeAll(() => useKeys("K1"));
  beforeEach(() => useKeys("K1"));

  afterEach(async () => {
    await prisma.credential.deleteMany({ where: { id: { in: createdIds.splice(0) } } });
  });

  afterAll(() => {
    for (const name of KEY_NAMES) {
      if (savedEnv[name] === undefined) delete process.env[name];
      else process.env[name] = savedEnv[name];
    }
  });

  it("refuses until the web app has written a row, and changes nothing", async () => {
    const id = await insert("google_calendar", BIG_KEY);
    const before = await read(id);

    const report = await service().encrypt({ apply: true });

    expect(report.ok).toBe(false);
    expect(await read(id)).toEqual(before);
  });

  it("encrypts plaintext and stale rows, leaves the rest, and changes nothing on a second run", async () => {
    const proof = await webRow();
    const plaintext = await insert("google_calendar", BIG_KEY);
    const { encryptedKey: staleEnvelope } = toStoredCredentialKey({
      type: "zoom_video",
      key: { access_token: "stale" },
    });
    const stale = await insert("zoom_video", `{"access_token": "newer"}`, staleEnvelope);
    const unlisted = await insert("office365_calendar", `{"access_token": "${SENTINEL}"}`);
    const empty = await insert("zoho_calendar", "{}");
    const untouched = await Promise.all([proof, unlisted, empty].map(read));

    const dryRun = await service().encrypt({ apply: false });
    expect(dryRun.ok).toBe(true);
    expect((await read(plaintext)).encryptedKey).toBeNull();

    const report = await service().encrypt({ apply: true });
    expect(report.lines.at(-1)).toBe("encrypted: 2, failed: 0");
    expect(report.lines.join("\n")).not.toContain(SENTINEL);

    for (const id of [plaintext, stale]) {
      const row = await read(id);
      expect(row.keyText).toBe("{}");
      expect(row.encryptedKey).not.toContain(SENTINEL);
    }
    expect(await tokenOf(stale)).toEqual({ access_token: "newer" });
    expect(await Promise.all([proof, unlisted, empty].map(read))).toEqual(untouched);

    const encrypted = await Promise.all([plaintext, stale].map(read));
    expect((await service().encrypt({ apply: true })).lines.at(-1)).toBe("encrypted: 0, failed: 0");
    expect(await Promise.all([plaintext, stale].map(read))).toEqual(encrypted);
  });

  it("restores the same key text after encrypt then decrypt", async () => {
    await webRow();
    const id = await insert("google_calendar", BIG_KEY);
    const before = await read(id);
    await service().encrypt({ apply: true });

    useKeys(null);
    expect((await service().decrypt({ apply: true })).ok).toBe(true);

    expect(await read(id)).toEqual(before);
    expect(before.keyText).toContain("12345678901234567890");
    expect((await service().decrypt({ apply: true })).lines.at(-1)).toBe("decrypted: 0, failed: 0");
  });

  it("only clears the envelope of a row whose key is newer", async () => {
    const { encryptedKey } = toStoredCredentialKey({ type: "google_calendar", key: { access_token: "old" } });
    const id = await insert("google_calendar", `{"access_token": "newer"}`, encryptedKey);

    useKeys(null);
    await service().decrypt({ apply: true });

    expect(await read(id)).toMatchObject({ keyText: `{"access_token": "newer"}`, encryptedKey: null });
  });

  it("rotates rows to the current key once the web app has written one with it", async () => {
    const old = await webRow();
    useKeys("K2");
    expect((await service().rotate({ apply: true })).ok).toBe(false);

    const proof = await webRow();
    const report = await service().rotate({ apply: true });

    expect(report.lines.at(-1)).toBe("rotated: 1, failed: 0");
    expect(JSON.parse((await read(old)).encryptedKey ?? "{}").kid).toBe("K2");
    expect(await tokenOf(old)).toEqual({ access_token: "web-row" });
    expect(await tokenOf(proof)).toEqual({ access_token: "web-row" });
    expect((await service().rotate({ apply: true })).lines.at(-1)).toBe("rotated: 0, failed: 0");
  });

  it("keeps the newer token when an older release refreshes a row while it is being encrypted", async () => {
    await webRow();
    const id = await insert("google_calendar", `{"access_token": "before"}`);
    const refresh = once(async () => {
      await prisma.credential.update({ where: { id }, data: { key: { access_token: "after" } } });
    });

    const report = await service(refresh).encrypt({ apply: true });

    expect(report.ok).toBe(true);
    expect((await read(id)).keyText).toBe("{}");
    expect(await tokenOf(id)).toEqual({ access_token: "after" });
  });

  it("keeps the newer token when the web app encrypts a row first", async () => {
    await webRow();
    const id = await insert("google_calendar", `{"access_token": "before"}`);

    const report = await service(once(() => webWrite(id, "after"))).encrypt({ apply: true });

    expect(report.ok).toBe(true);
    expect(report.lines).toContain(
      `changed by the web app meanwhile, nothing left to do: credential ${id} (google_calendar)`
    );
    expect(await tokenOf(id)).toEqual({ access_token: "after" });
  });

  it.each([
    "K1",
    null,
  ] as const)("keeps the newer token when a refresh lands during decrypt, written with current=%s", async (writerKey) => {
    const id = await webRow();
    useKeys(null);
    const refresh = once(async () => {
      useKeys(writerKey);
      await webWrite(id, "after");
      useKeys(null);
    });

    const report = await service(refresh).decrypt({ apply: true });

    expect(report.ok).toBe(true);
    expect((await read(id)).encryptedKey).toBeNull();
    expect(await tokenOf(id)).toEqual({ access_token: "after" });
  });

  it("keeps the newer token when a refresh lands during rotate", async () => {
    const id = await webRow();
    useKeys("K2");
    await webRow();

    const report = await service(once(() => webWrite(id, "after"))).rotate({ apply: true });

    expect(report.ok).toBe(true);
    expect(await tokenOf(id)).toEqual({ access_token: "after" });
  });

  it("runs from the command line without printing a token", async () => {
    await insert("google_calendar", BIG_KEY);
    const root = path.resolve(__dirname, "../../../..");
    const run = (args: string[]) =>
      promisify(execFile)(
        path.join(root, "node_modules/.bin/ts-node"),
        ["--transpile-only", "scripts/credential-encryption.ts", ...args],
        { cwd: root, env: process.env }
      ).catch((error: { code: number; stdout: string; stderr: string }) => error);

    // Read-only on purpose: the command line sees every row in the database
    const status = await run(["status"]);
    expect(status.stdout).toContain("keyring: mode=encrypting current=K1 keys=K1,K2");
    expect(status.stdout).toContain("google_calendar plaintext=");
    expect(status.stdout + status.stderr).not.toContain(SENTINEL);

    const mistyped = await run(["encrypt", "--aply"]);
    expect(mistyped).toMatchObject({ code: 2 });
  });
});
