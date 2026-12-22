/**
 * Encrypts, decrypts and rotates saved Google, Zoho and Zoom connections.
 * See .claude/docs/runbooks/credential-encryption.md before using --apply.
 */
import process from "node:process";
import { CredentialEncryptionRepository } from "@calcom/features/credentials/repositories/CredentialEncryptionRepository";
import { CredentialEncryptionService } from "@calcom/features/credentials/services/CredentialEncryptionService";
import { customPrisma } from "@calcom/prisma";

const USAGE =
  "Usage: npx ts-node --transpile-only scripts/credential-encryption.ts status|encrypt|decrypt|rotate [--apply]";
const MODES = ["status", "encrypt", "decrypt", "rotate"] as const;

async function main() {
  const [command, ...flags] = process.argv.slice(2);
  const mode = MODES.find((candidate) => candidate === command);
  // A mistyped flag must not silently turn into a dry run that looks like a real one
  if (!mode || flags.some((flag) => flag !== "--apply")) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }

  // Prisma's own logging can print the values of a failed query
  const prisma = customPrisma({ log: [] });
  const service = new CredentialEncryptionService({
    repository: new CredentialEncryptionRepository(prisma),
  });

  try {
    const apply = flags.includes("--apply");
    const report = mode === "status" ? await service.status() : await service[mode]({ apply });
    for (const line of report.lines) console.log(line);
    process.exitCode = report.ok ? 0 : 1;
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .catch((error: unknown) => {
    console.error(`failed: ${error instanceof Error ? error.constructor.name : "UnknownError"}`);
    process.exitCode = 1;
  })
  // Importing @calcom/prisma opens a default client that would otherwise keep the process alive
  .finally(() => process.exit());
