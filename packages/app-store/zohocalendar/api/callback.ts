import { relinkInvalidCalendars } from "@calcom/lib/connectedCalendar";
import { WEBAPP_URL } from "@calcom/lib/constants";
import { toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";
import { getSafeRedirectUrl } from "@calcom/lib/getSafeRedirectUrl";
import logger from "@calcom/lib/logger";
import { safeStringify } from "@calcom/lib/safeStringify";
import { defaultHandler } from "@calcom/lib/server/defaultHandler";
import { defaultResponder } from "@calcom/lib/server/defaultResponder";
import prisma from "@calcom/prisma";
import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import getAppKeysFromSlug from "../../_utils/getAppKeysFromSlug";
import getInstalledAppPath from "../../_utils/getInstalledAppPath";
import { getOAuthErrorRedirectUrl } from "../../_utils/oauth/getOAuthErrorRedirectUrl";
import { requireOAuthState } from "../../_utils/oauth/requireOAuthState";
import { revokeOAuthToken } from "../../_utils/oauth/revokeOAuthToken";
import config from "../config.json";
import { resolveZohoDataCentre } from "../lib/dataCentres";
import { requestZohoToken, ZOHO_TIMEOUT_MS } from "../lib/requestZohoToken";
import type { ZohoAuthCredentials } from "../types/ZohoCalendar";
import { appKeysSchema as zohoKeysSchema } from "../zod";

const log = logger.getSubLogger({ prefix: [`[[zohocalendar/api/callback]`] });

const calendarListSchema = z.object({
  calendars: z.array(
    z.object({
      uid: z.string().optional(),
      isdefault: z.boolean().optional(),
      privilege: z.string().optional(),
    })
  ),
});

async function getCalendarList(calendarHost: string, accessToken: string) {
  const response = await fetch(`https://${calendarHost}/api/v1/calendars`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(ZOHO_TIMEOUT_MS),
  });
  const parsed = calendarListSchema.safeParse(await response.json().catch(() => null));
  if (!response.ok || !parsed.success) {
    log.error("Listing Zoho calendars failed", safeStringify({ status: response.status }));
    return null;
  }
  return parsed.data.calendars;
}

async function getHandler(req: NextApiRequest, res: NextApiResponse) {
  const { code, location, error: providerError } = req.query;

  if (!req.session?.user?.id) {
    return res.status(401).json({ message: "You must be logged in to do this" });
  }

  const state = requireOAuthState(req, res, config.slug);
  if (!state) return;

  const redirectWithError = (errorCode: string) => {
    res.redirect(getOAuthErrorRedirectUrl(state, config.slug, errorCode));
  };
  const redirectToApp = () => {
    res.redirect(
      getSafeRedirectUrl(state.returnTo) ??
        getInstalledAppPath({ variant: config.variant, slug: config.slug })
    );
  };

  if (providerError || typeof code !== "string") {
    return redirectWithError("oauth_access_denied");
  }

  const dataCentre =
    location === undefined || typeof location === "string" ? resolveZohoDataCentre(location) : null;
  if (!dataCentre) {
    return redirectWithError("zoho_unsupported_data_centre");
  }

  const appKeys = await getAppKeysFromSlug(config.slug);
  const { client_id, client_secret } = zohoKeysSchema.parse(appKeys);

  // A timeout or network failure rejects, which would leave the browser on a raw error page
  const tokenResult = await requestZohoToken(dataCentre.accountsHost, {
    client_id,
    grant_type: "authorization_code",
    client_secret,
    redirect_uri: `${WEBAPP_URL}/api/integrations/${config.slug}/callback`,
    code,
  }).catch(() => null);
  const token = tokenResult?.token;

  if (!token?.refresh_token) {
    log.error(
      "get access_token failed",
      safeStringify({ status: tokenResult?.status, errorCode: tokenResult?.errorCode })
    );
    return redirectWithError("oauth_connection_failed");
  }

  const key: ZohoAuthCredentials = {
    access_token: token.access_token,
    refresh_token: token.refresh_token,
    expires_in: Math.round(Date.now() / 1000 + token.expires_in),
    server_location: dataCentre.serverLocation,
  };

  const calendars = await getCalendarList(dataCentre.calendarHost, key.access_token).catch(() => null);
  const defaultUid = calendars?.find((calendar) => calendar.isdefault)?.uid;

  if (!calendars || !defaultUid) {
    // Nothing will be stored, so the grant just issued must not be left behind
    await revokeOAuthToken({ type: config.type, key, encryptedKey: null });
    return redirectWithError(calendars ? "no_default_calendar" : "oauth_connection_failed");
  }

  const userId = req.session.user.id;
  const credential = await prisma.credential.create({
    data: {
      type: config.type,
      ...toStoredCredentialKey({ type: config.type, key }),
      userId,
      appId: config.slug,
    },
  });
  const defaultCalendar = { userId, integration: config.type, externalId: defaultUid };

  try {
    // The unique index cannot catch a repeat here, because eventTypeId is NULL and NULLs never collide
    const existing = await prisma.selectedCalendar.findMany({
      where: { ...defaultCalendar, eventTypeId: null },
      select: { credential: { select: { invalid: true } } },
    });
    if (existing.some((row) => row.credential && !row.credential.invalid)) {
      // Not revoked: it is unconfirmed that Zoho's revoke would spare the working connection's grant
      log.warn(
        "Zoho account already linked, discarding the new connection without revoking its token",
        safeStringify({ credentialId: credential.id })
      );
      await prisma.credential.delete({ where: { id: credential.id } });
      return redirectWithError("account_already_linked");
    }
    if (!existing.length) {
      await prisma.selectedCalendar.create({ data: { ...defaultCalendar, credentialId: credential.id } });
    }
  } catch {
    await prisma.credential.delete({ where: { id: credential.id } });
    return redirectWithError("something_went_wrong");
  }

  // The new credential is kept if this fails, since deleting it would take the moved calendars with it
  try {
    await prisma.selectedCalendar.updateMany({
      where: {
        ...defaultCalendar,
        OR: [{ credentialId: null, delegationCredentialId: null }, { credential: { invalid: true } }],
      },
      data: { credentialId: credential.id },
    });
    await relinkInvalidCalendars({
      userId,
      integration: config.type,
      credentialId: credential.id,
      getCalendars: async () =>
        calendars.flatMap((calendar) =>
          calendar.uid ? [{ externalId: calendar.uid, owned: calendar.privilege === "owner" }] : []
        ),
    });
  } catch {
    log.error("Relinking Zoho calendars failed", safeStringify({ credentialId: credential.id }));
    return redirectWithError("something_went_wrong");
  }

  redirectToApp();
}

export default defaultHandler({
  GET: Promise.resolve({ default: defaultResponder(getHandler) }),
});
