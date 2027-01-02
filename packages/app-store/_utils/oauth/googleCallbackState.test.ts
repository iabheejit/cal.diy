import { Prisma } from "@calcom/prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler from "../../googlecalendar/api/callback";
import { issueState, mockRequest, REJECTED_STATES } from "./callbackStateFixtures";
import { encodeOAuthState } from "./encodeOAuthState";

const mocks = vi.hoisted(() => ({
  getToken: vi.fn(),
  createCredential: vi.fn(),
  deleteCredential: vi.fn(),
  getPrimaryCalendar: vi.fn(),
  upsertSelectedCalendar: vi.fn(),
  getGoogleAppKeys: vi.fn(),
  relinkInvalidCalendars: vi.fn(),
  renewSelectedCalendar: vi.fn(),
  installGoogleMeet: vi.fn(),
}));

vi.mock("../../googlecalendar/lib/installGoogleMeet", () => ({ installGoogleMeet: mocks.installGoogleMeet }));
vi.mock("googleapis-common", () => ({
  OAuth2Client: class {
    getToken = mocks.getToken;
    setCredentials = vi.fn();
  },
}));
vi.mock("@googleapis/calendar", () => ({ calendar_v3: { Calendar: class {} } }));
vi.mock("../../googlecalendar/lib/getGoogleAppKeys", () => ({ getGoogleAppKeys: mocks.getGoogleAppKeys }));
vi.mock("@calcom/app-store/googlecalendar/lib/CalendarService", () => ({
  createGoogleCalendarServiceWithGoogleType: () => ({
    getPrimaryCalendar: mocks.getPrimaryCalendar,
    upsertSelectedCalendar: mocks.upsertSelectedCalendar,
  }),
}));
vi.mock("@calcom/features/credentials/repositories/CredentialRepository", () => ({
  CredentialRepository: { create: mocks.createCredential, deleteById: mocks.deleteCredential },
}));
vi.mock("@calcom/features/credentials/services/CredentialDataService", () => ({
  buildCredentialCreateData: (data: object) => data,
}));
vi.mock("@calcom/lib/connectedCalendar", () => ({
  renewSelectedCalendarCredentialId: mocks.renewSelectedCalendar,
  relinkInvalidCalendars: mocks.relinkInvalidCalendars,
}));
vi.mock("./updateProfilePhotoGoogle", () => ({ updateProfilePhotoGoogle: vi.fn() }));

async function callback(query: Record<string, string | undefined>, userId?: number | null) {
  const defined = Object.fromEntries(
    Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined)
  );
  const request = mockRequest(defined, userId);
  await handler(request.req, request.res);
  return request;
}

describe("google calendar callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXTAUTH_SECRET", "test-secret");
    mocks.getGoogleAppKeys.mockResolvedValue({ client_id: "id", client_secret: "secret" });
    mocks.getToken.mockResolvedValue({
      tokens: {
        access_token: "token",
        scope:
          "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events",
      },
    });
    mocks.createCredential.mockResolvedValue({ id: 10 });
    mocks.getPrimaryCalendar.mockResolvedValue({ id: "host@example.com" });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(REJECTED_STATES)("exchanges no code when the state is %s", async (_name, state) => {
    const { redirectUrl } = await callback({ code: "abc", state: state() });

    expect(redirectUrl()).toBe("/apps/google-calendar?error=oauth_state_invalid");
    expect(mocks.getToken).not.toHaveBeenCalled();
    expect(mocks.createCredential).not.toHaveBeenCalled();
  });

  it("connects with a valid state", async () => {
    const { redirectUrl } = await callback({ code: "abc", state: issueState() });

    expect(mocks.getToken).toHaveBeenCalledWith("abc");
    expect(mocks.createCredential).toHaveBeenCalledTimes(1);
    expect(mocks.installGoogleMeet).toHaveBeenCalledWith(1);
    expect(redirectUrl()).toBe("http://app.cal.local:3000/done");
  });

  it.each([
    [true, 1, "http://app.cal.local:3000/done"],
    [false, 0, "http://app.cal.local:3000/done?error=account_already_linked"],
  ])("installs Google Meet for an already selected calendar only if it was taken over (%s)", async (takenOver, installs, url) => {
    mocks.upsertSelectedCalendar.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" })
    );
    mocks.renewSelectedCalendar.mockResolvedValueOnce(takenOver);

    const { redirectUrl } = await callback({ code: "abc", state: issueState() });

    expect(mocks.installGoogleMeet).toHaveBeenCalledTimes(installs);
    expect(redirectUrl()).toBe(url);
  });

  it("connects when the add route was opened without any state", async () => {
    const state = encodeOAuthState(mockRequest({}).req);

    await callback({ code: "abc", state });

    expect(mocks.createCredential).toHaveBeenCalledTimes(1);
  });

  it("requires a session before anything else", async () => {
    const { status } = await callback({ code: "abc", state: issueState() }, null);

    expect(status()).toBe(401);
    expect(mocks.getToken).not.toHaveBeenCalled();
  });

  it.each([
    ["a provider error", { error: "access_denied", code: "abc" }],
    ["no code", {}],
  ])("redirects without exchanging on %s", async (_name, query) => {
    const { redirectUrl } = await callback({ ...query, state: issueState() });

    expect(redirectUrl()).toBe("http://app.cal.local:3000/done?error=oauth_access_denied");
    expect(mocks.getToken).not.toHaveBeenCalled();
  });

  it("says so when Google permissions were left unticked", async () => {
    mocks.getToken.mockResolvedValue({
      tokens: { access_token: "token", scope: "https://www.googleapis.com/auth/calendar.readonly" },
    });

    const { redirectUrl } = await callback({ code: "abc", state: issueState() });

    expect(mocks.createCredential).not.toHaveBeenCalled();
    expect(redirectUrl()).toBe("http://app.cal.local:3000/done?error=oauth_missing_permissions");
  });

  it("drops the new connection when its primary calendar cannot be read", async () => {
    mocks.getPrimaryCalendar.mockRejectedValue(new Error("SENTINEL_GRANT"));

    const { redirectUrl } = await callback({ code: "abc", state: issueState() });

    expect(mocks.deleteCredential).toHaveBeenCalledWith({ id: 10 });
    expect(mocks.upsertSelectedCalendar).not.toHaveBeenCalled();
    expect(mocks.installGoogleMeet).not.toHaveBeenCalled();
    expect(redirectUrl()).toBe("http://app.cal.local:3000/done?error=oauth_connection_failed");
  });

  it("moves calendars off a broken connection, and still connects if that fails", async () => {
    mocks.relinkInvalidCalendars.mockRejectedValue(new Error("db down"));

    const { redirectUrl } = await callback({ code: "abc", state: issueState() });

    expect(mocks.relinkInvalidCalendars).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 1, integration: "google_calendar", credentialId: 10 })
    );
    expect(redirectUrl()).toBe("http://app.cal.local:3000/done");
  });

  it("does not echo or keep the token exchange error", async () => {
    const consoleError = vi.spyOn(console, "error");
    mocks.getToken.mockRejectedValue(new Error("SENTINEL_GRANT"));

    const request = await callback({ code: "abc", state: issueState() });

    expect(request.status()).toBe(400);
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("SENTINEL_GRANT");
    expect(mocks.createCredential).not.toHaveBeenCalled();
  });
});
