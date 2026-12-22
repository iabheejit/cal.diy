import prismock from "@calcom/testing/lib/__mocks__/prisma";
import "../__mocks__/features.repository";
import "../__mocks__/getGoogleAppKeys";
import { getLastCreatedOAuth2Client, MOCK_OAUTH2_TOKEN, setCredentialsMock } from "../__mocks__/googleapis";
import { readCredentialKey, toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";
import type { CredentialForCalendarServiceWithEmail } from "@calcom/types/Credential";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarAuth } from "../CalendarAuth";

const OLD_TOKEN = {
  access_token: "old-access",
  refresh_token: "old-refresh",
  scope: "https://www.googleapis.com/auth/calendar.events",
  token_type: "Bearer",
  expiry_date: 1,
};

const useKey = (byte: number) => {
  vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_K1", Buffer.alloc(32, byte).toString("base64"));
  vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_CURRENT", "K1");
};

const createEncrypted = async () => {
  const row = await prismock.credential.create({
    data: {
      type: "google_calendar",
      userId: 1,
      ...toStoredCredentialKey({ type: "google_calendar", key: OLD_TOKEN }),
    },
  });
  return { ...row, user: null, delegatedTo: null } as unknown as CredentialForCalendarServiceWithEmail;
};

const loadRow = (id: number) => prismock.credential.findUniqueOrThrow({ where: { id } });

describe("CalendarAuth with an encrypted credential", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useKey(1);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("uses the decrypted token and writes the refreshed one back encrypted", async () => {
    const credential = await createEncrypted();

    await new CalendarAuth(credential).getClient();

    expect(setCredentialsMock.mock.calls[0][0]).toMatchObject({ refresh_token: "old-refresh" });
    expect(getLastCreatedOAuth2Client()?.refreshToken).toHaveBeenCalledWith("old-refresh");
    const stored = await loadRow(credential.id);
    expect(stored.key).toEqual({});
    expect(readCredentialKey(stored)).toMatchObject({ access_token: MOCK_OAUTH2_TOKEN.access_token });
  });

  it("fails and leaves the row alone when the key is wrong", async () => {
    const credential = await createEncrypted();
    const before = await loadRow(credential.id);
    useKey(2);

    await expect(new CalendarAuth(credential).getClient()).rejects.toThrow("Unable to read the key");

    expect(setCredentialsMock).not.toHaveBeenCalled();
    expect(await loadRow(credential.id)).toEqual(before);
  });
});
