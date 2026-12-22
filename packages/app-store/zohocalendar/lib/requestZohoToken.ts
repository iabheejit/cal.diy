import { z } from "zod";

// Without it a hung Zoho request holds up slot checks and app removal far longer than a web request lasts
export const ZOHO_TIMEOUT_MS = 10_000;

const tokenResponseSchema = z.object({
  access_token: z.string().optional(),
  refresh_token: z.string().optional(),
  expires_in: z.coerce.number().positive().optional(),
  error: z.string().optional(),
});

/**
 * Parameters go in the form body, never the URL, because they include the client secret and a code or token.
 * `token` is null on any failure; only `status` and `errorCode` are safe to log.
 */
export async function requestZohoToken(accountsHost: string, params: Record<string, string>) {
  const response = await fetch(`https://${accountsHost}/oauth/v2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(ZOHO_TIMEOUT_MS),
  });
  const parsed = tokenResponseSchema.safeParse(await response.json().catch(() => null));
  const body = parsed.success ? parsed.data : {};
  const { access_token, refresh_token, expires_in = 3600, error: errorCode } = body;

  return {
    status: response.status,
    errorCode,
    token: response.ok && !errorCode && access_token ? { access_token, refresh_token, expires_in } : null,
  };
}
