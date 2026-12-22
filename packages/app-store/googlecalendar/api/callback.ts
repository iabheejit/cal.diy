import { createGoogleCalendarServiceWithGoogleType } from "@calcom/app-store/googlecalendar/lib/CalendarService";
import { CredentialRepository } from "@calcom/features/credentials/repositories/CredentialRepository";
import { buildCredentialCreateData } from "@calcom/features/credentials/services/CredentialDataService";
import { relinkInvalidCalendars, renewSelectedCalendarCredentialId } from "@calcom/lib/connectedCalendar";
import {
  GOOGLE_CALENDAR_SCOPES,
  SCOPE_USERINFO_PROFILE,
  WEBAPP_URL,
  WEBAPP_URL_FOR_OAUTH,
} from "@calcom/lib/constants";
import { getSafeRedirectUrl } from "@calcom/lib/getSafeRedirectUrl";
import { HttpError } from "@calcom/lib/http-error";
import logger from "@calcom/lib/logger";
import { safeStringify } from "@calcom/lib/safeStringify";
import { defaultHandler } from "@calcom/lib/server/defaultHandler";
import { defaultResponder } from "@calcom/lib/server/defaultResponder";
import { Prisma } from "@calcom/prisma/client";
import { calendar_v3 } from "@googleapis/calendar";
import { OAuth2Client } from "googleapis-common";
import type { NextApiRequest, NextApiResponse } from "next";
import getInstalledAppPath from "../../_utils/getInstalledAppPath";
import { getOAuthErrorRedirectUrl } from "../../_utils/oauth/getOAuthErrorRedirectUrl";
import { requireOAuthState } from "../../_utils/oauth/requireOAuthState";
import { updateProfilePhotoGoogle } from "../../_utils/oauth/updateProfilePhotoGoogle";
import { getGoogleAppKeys } from "../lib/getGoogleAppKeys";

const log = logger.getSubLogger({ prefix: ["googlecalendar/api/callback"] });

async function getHandler(req: NextApiRequest, res: NextApiResponse) {
  if (!req.session?.user?.id) {
    throw new HttpError({ statusCode: 401, message: "You must be logged in to do this" });
  }

  const state = requireOAuthState(req, res, "google-calendar");
  if (!state) return;

  const { code, error: providerError } = req.query;
  if (providerError || typeof code !== "string" || !code) {
    res.redirect(getOAuthErrorRedirectUrl(state, "google-calendar", "oauth_access_denied"));
    return;
  }

  const { client_id, client_secret } = await getGoogleAppKeys();

  const redirect_uri = `${WEBAPP_URL_FOR_OAUTH}/api/integrations/googlecalendar/callback`;

  const oAuth2Client = new OAuth2Client(client_id, client_secret, redirect_uri);

  const token = await oAuth2Client.getToken(code).catch(() => {
    // The original error carries the grant request, so it is not kept as a cause
    throw new HttpError({ statusCode: 400, message: "Unable to connect Google Calendar" });
  });
  const key = token.tokens;
  const grantedScopes = token.tokens.scope?.split(" ") ?? [];
  // Check if we have granted all required permissions
  const hasMissingRequiredScopes = GOOGLE_CALENDAR_SCOPES.some((scope) => !grantedScopes.includes(scope));
  if (hasMissingRequiredScopes) {
    if (!state.fromApp) {
      throw new HttpError({
        statusCode: 400,
        message: "You must grant all permissions to use this integration",
      });
    }
    res.redirect(
      getSafeRedirectUrl(state.onErrorReturnTo) ??
        getSafeRedirectUrl(state.returnTo) ??
        `${WEBAPP_URL}/apps/installed`
    );
    return;
  }

  oAuth2Client.setCredentials(key);

  const gcalCredentialData = buildCredentialCreateData({
    userId: req.session.user.id,
    key,
    appId: "google-calendar",
    type: "google_calendar",
  });
  const gcalCredential = await CredentialRepository.create(gcalCredentialData);

  const gCalService = createGoogleCalendarServiceWithGoogleType({
    ...gcalCredential,
    user: null,
    delegatedTo: null,
  });

  const calendar = new calendar_v3.Calendar({
    auth: oAuth2Client,
  });

  let primaryCal: Awaited<ReturnType<typeof gCalService.getPrimaryCalendar>>;
  try {
    primaryCal = await gCalService.getPrimaryCalendar(calendar);
  } catch {
    log.warn("Reading the primary calendar failed", safeStringify({ credentialId: gcalCredential.id }));
    // Kept, it would look connected although none of its calendars are checked
    await CredentialRepository.deleteById({ id: gcalCredential.id });
    res.redirect(getOAuthErrorRedirectUrl(state, "google-calendar", "oauth_connection_failed"));
    return;
  }

  // If we still don't have a primary calendar skip creating the selected calendar.
  // It can be toggled on later.
  if (!primaryCal?.id) {
    res.redirect(
      getSafeRedirectUrl(state.returnTo) ??
        getInstalledAppPath({ variant: "calendar", slug: "google-calendar" })
    );
    return;
  }

  // Only attempt to update the user's profile photo if the user has granted the required scope
  if (grantedScopes.includes(SCOPE_USERINFO_PROFILE)) {
    await updateProfilePhotoGoogle(oAuth2Client, req.session.user.id);
  }

  const selectedCalendarWhereUnique = {
    userId: req.session.user.id,
    externalId: primaryCal.id,
    integration: "google_calendar",
  };

  // Wrapping in a try/catch to reduce chance of race conditions-
  // also this improves performance for most of the happy-paths.
  try {
    await gCalService.upsertSelectedCalendar({
      // First install should add a user-level selectedCalendar only.
      eventTypeId: null,
      externalId: selectedCalendarWhereUnique.externalId,
    });
  } catch (error) {
    let errorMessage = "something_went_wrong";
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // it is possible a selectedCalendar was orphaned, in this situation-
      // we want to recover by connecting the existing selectedCalendar to the new Credential.
      if (await renewSelectedCalendarCredentialId(selectedCalendarWhereUnique, gcalCredential.id)) {
        res.redirect(
          getSafeRedirectUrl(state.returnTo) ??
            getInstalledAppPath({ variant: "calendar", slug: "google-calendar" })
        );
        return;
      }
      // else
      errorMessage = "account_already_linked";
    }
    await CredentialRepository.deleteById({ id: gcalCredential.id });
    res.redirect(getOAuthErrorRedirectUrl(state, "google-calendar", errorMessage));
    return;
  }

  // Only the primary calendar was moved above; others may still point at a connection that stopped working
  try {
    await relinkInvalidCalendars({
      userId: req.session.user.id,
      integration: "google_calendar",
      credentialId: gcalCredential.id,
      getCalendars: async () =>
        (await gCalService.getAllCalendars(calendar, ["id", "accessRole"])).flatMap((cal) =>
          cal.id ? [{ externalId: cal.id, owned: cal.accessRole === "owner" }] : []
        ),
    });
  } catch {
    log.warn("Relinking Google calendars failed", safeStringify({ credentialId: gcalCredential.id }));
  }

  // No need to install? Redirect to the returnTo URL
  if (!state.installGoogleVideo) {
    res.redirect(
      getSafeRedirectUrl(state.returnTo) ??
        getInstalledAppPath({ variant: "calendar", slug: "google-calendar" })
    );
    return;
  }

  const existingGoogleMeetCredential = await CredentialRepository.findFirstByUserIdAndType({
    userId: req.session.user.id,
    type: "google_video",
  });

  // If the user already has a google meet credential, there's nothing to do in here
  if (existingGoogleMeetCredential) {
    res.redirect(
      getSafeRedirectUrl(`${WEBAPP_URL}/apps/installed/conferencing?hl=google-meet`) ??
        getInstalledAppPath({ variant: "conferencing", slug: "google-meet" })
    );
    return;
  }

  // Create a new google meet credential
  const googleMeetCredentialData = buildCredentialCreateData({
    userId: req.session.user.id,
    type: "google_video",
    key: {},
    appId: "google-meet",
  });
  await CredentialRepository.create(googleMeetCredentialData);
  res.redirect(
    getSafeRedirectUrl(`${WEBAPP_URL}/apps/installed/conferencing?hl=google-meet`) ??
      getInstalledAppPath({ variant: "conferencing", slug: "google-meet" })
  );
}

export default defaultHandler({
  GET: Promise.resolve({ default: defaultResponder(getHandler) }),
});
