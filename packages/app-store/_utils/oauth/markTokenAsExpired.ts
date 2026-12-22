import { toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";
import prisma from "@calcom/prisma";
import type { CredentialPayload } from "@calcom/types/Credential";
import { getTokenObjectFromCredential } from "./getTokenObjectFromCredential";

export const markTokenAsExpired = async (credential: CredentialPayload) => {
  const tokenResponse = getTokenObjectFromCredential(credential);
  await prisma.credential.update({
    where: {
      id: credential.id,
    },
    data: toStoredCredentialKey({
      type: credential.type,
      key: {
        ...tokenResponse,
        expiry_date: Date.now() - 3600 * 1000,
      },
    }),
  });
};
