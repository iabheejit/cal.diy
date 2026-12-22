import { readCredentialKey } from "@calcom/lib/crypto/credentialKey";
import logger from "@calcom/lib/logger";
import { safeStringify } from "@calcom/lib/safeStringify";
import { z } from "zod";
import { resolveZohoDataCentre } from "../../zohocalendar/lib/dataCentres";
import { getZoomAppKeys } from "../../zoomvideo/lib/getZoomAppKeys";

const log = logger.getSubLogger({ prefix: ["app-store/_utils/oauth/revokeOAuthToken"] });

const REVOKE_TIMEOUT_MS = 5000;

const tokenSchema = z.object({
  access_token: z.string().optional(),
  refresh_token: z.string().optional(),
  expiry_date: z.number().optional(),
  server_location: z.string().optional(),
});

type Token = z.infer<typeof tokenSchema>;

export type RevocableToken = {
  /** Credential id, only used in logs. Absent when the token was never saved. */
  id?: number;
  type: string;
  key: unknown;
  encryptedKey: string | null;
};

function postForm(
  url: string,
  params: Record<string, string>,
  signal: AbortSignal,
  headers?: Record<string, string>
) {
  return fetch(url, { method: "POST", headers, body: new URLSearchParams(params), signal });
}

async function revokeGoogle(token: Token, signal: AbortSignal) {
  const value = token.refresh_token || token.access_token;
  if (!value) return null;
  return postForm("https://oauth2.googleapis.com/revoke", { token: value }, signal);
}

async function revokeZoho(token: Token, signal: AbortSignal) {
  const centre = resolveZohoDataCentre(token.server_location);
  if (!centre || !token.refresh_token) return null;
  return postForm(
    `https://${centre.accountsHost}/oauth/v2/token/revoke`,
    { token: token.refresh_token },
    signal
  );
}

async function revokeZoom(token: Token, signal: AbortSignal) {
  const { client_id, client_secret } = await getZoomAppKeys();
  const headers = {
    Authorization: `Basic ${Buffer.from(`${client_id}:${client_secret}`).toString("base64")}`,
  };

  let accessToken = token.access_token;
  const isExpired = token.expiry_date !== undefined && token.expiry_date <= Date.now();
  if (isExpired && token.refresh_token) {
    const response = await postForm(
      "https://zoom.us/oauth/token",
      { grant_type: "refresh_token", refresh_token: token.refresh_token },
      signal,
      headers
    );
    if (!response.ok) return response;
    accessToken = tokenSchema.parse(await response.json()).access_token;
  }

  if (!accessToken) return null;
  return postForm("https://zoom.us/oauth/revoke", { token: accessToken }, signal, headers);
}

const REVOKERS = new Map([
  ["google_calendar", revokeGoogle],
  ["zoho_calendar", revokeZoho],
  ["zoom_video", revokeZoom],
]);

/**
 * Asks the provider to revoke a token. Best effort: it never throws, gives up after five seconds,
 * and does nothing for types without a provider revoke.
 */
export async function revokeOAuthToken({ id, type, key, encryptedKey }: RevocableToken): Promise<void> {
  const revoke = REVOKERS.get(type);
  if (!revoke) return;

  try {
    const token = tokenSchema.safeParse(readCredentialKey({ id, type, key, encryptedKey }));
    const response = token.success ? await revoke(token.data, AbortSignal.timeout(REVOKE_TIMEOUT_MS)) : null;

    if (!response) {
      log.warn("Token revoke skipped", safeStringify({ credentialId: id, type }));
    } else if (!response.ok) {
      log.warn("Token revoke failed", safeStringify({ credentialId: id, type, status: response.status }));
    }
  } catch {
    // The error is dropped on purpose: it can carry the request, and so the token
    log.warn("Token revoke failed", safeStringify({ credentialId: id, type }));
  }
}
