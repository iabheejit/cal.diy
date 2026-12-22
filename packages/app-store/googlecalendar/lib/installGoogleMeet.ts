import { CredentialRepository } from "@calcom/features/credentials/repositories/CredentialRepository";
import { buildCredentialCreateData } from "@calcom/features/credentials/services/CredentialDataService";
import logger from "@calcom/lib/logger";
import { safeStringify } from "@calcom/lib/safeStringify";
import { prisma } from "@calcom/prisma";

const log = logger.getSubLogger({ prefix: ["googlecalendar/lib/installGoogleMeet"] });

/**
 * Meet links are created through the Google Calendar connection, so hosts need no separate sign-in for them.
 * Never throws: the calendar is already connected, and Google Meet can still be installed from its own page.
 */
export async function installGoogleMeet(userId: number): Promise<void> {
  try {
    const app = await prisma.app.findUnique({ where: { slug: "google-meet" }, select: { enabled: true } });
    if (!app?.enabled) return;

    if (await CredentialRepository.findFirstByUserIdAndType({ userId, type: "google_video" })) return;

    await CredentialRepository.create(
      buildCredentialCreateData({ userId, type: "google_video", key: {}, appId: "google-meet" })
    );
  } catch {
    log.warn("Installing Google Meet failed", safeStringify({ userId }));
  }
}
