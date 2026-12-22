import type { PrismaClient } from "@calcom/prisma/client";

export type StoredCredentialRow = {
  id: number;
  type: string;
  /** The key column as Postgres prints it, so that it can be compared and restored without loss */
  keyText: string;
  encryptedKey: string | null;
};

type StoredCredentialValues = { keyText: string; encryptedKey: string | null };

// Raw SQL because each update must only apply while the row still holds what was read
export class CredentialEncryptionRepository {
  constructor(private prismaClient: PrismaClient) {}

  async findManyByTypes(types: readonly string[]): Promise<StoredCredentialRow[]> {
    return this.prismaClient.$queryRaw<StoredCredentialRow[]>`
      SELECT "id", "type", "key"::text AS "keyText", "encryptedKey"
      FROM "Credential"
      WHERE "type" = ANY(${[...types]})
      ORDER BY "id"`;
  }

  async findById(id: number): Promise<StoredCredentialRow | null> {
    const rows = await this.prismaClient.$queryRaw<StoredCredentialRow[]>`
      SELECT "id", "type", "key"::text AS "keyText", "encryptedKey"
      FROM "Credential"
      WHERE "id" = ${id}`;
    return rows[0] ?? null;
  }

  async updateWhereKeyUnchanged({
    id,
    expectedKeyText,
    data,
  }: {
    id: number;
    expectedKeyText: string;
    data: StoredCredentialValues;
  }): Promise<number> {
    return this.prismaClient.$executeRaw`
      UPDATE "Credential"
      SET "key" = ${data.keyText}::jsonb, "encryptedKey" = ${data.encryptedKey}
      WHERE "id" = ${id} AND "key"::text = ${expectedKeyText}`;
  }

  async updateWhereKeyAndEncryptedKeyUnchanged({
    id,
    expectedKeyText,
    expectedEncryptedKey,
    data,
  }: {
    id: number;
    expectedKeyText: string;
    expectedEncryptedKey: string | null;
    data: StoredCredentialValues;
  }): Promise<number> {
    return this.prismaClient.$executeRaw`
      UPDATE "Credential"
      SET "key" = ${data.keyText}::jsonb, "encryptedKey" = ${data.encryptedKey}
      WHERE "id" = ${id}
        AND "key"::text = ${expectedKeyText}
        AND "encryptedKey" IS NOT DISTINCT FROM ${expectedEncryptedKey}`;
  }
}
