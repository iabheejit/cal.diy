import { toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";

export type CredentialCreateData = {
  type: string;
  key: object;
  userId: number;
  appId: string;
  delegationCredentialId?: string | null;
  encryptedKey?: string | null;
};

export function buildCredentialCreateData(data: {
  type: string;
  key: object;
  userId: number;
  appId: string;
  delegationCredentialId?: string | null;
}): CredentialCreateData {
  return { ...data, ...toStoredCredentialKey(data) };
}
