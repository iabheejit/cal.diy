import prismaMock from "@calcom/testing/lib/__mocks__/prisma";
import { toStoredCredentialKey } from "@calcom/lib/crypto/credentialKey";
import type { SelectedCalendar } from "@calcom/prisma/client";
import type { CalendarEvent } from "@calcom/types/Calendar";
import type { CredentialForCalendarService } from "@calcom/types/Credential";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEvent, updateEvent } from "./CalendarManager";
import getCalendarsEvents from "./getCalendarsEvents";

const { googleClient, googleCalendarApi } = vi.hoisted(() => ({
  googleClient: vi.fn(),
  googleCalendarApi: vi.fn(),
}));

vi.mock("googleapis-common", async (importOriginal) => ({
  ...(await importOriginal<typeof import("googleapis-common")>()),
  OAuth2Client: googleClient,
}));
vi.mock("@googleapis/calendar", () => ({ calendar_v3: { Calendar: googleCalendarApi } }));
vi.mock("@calcom/features/flags/features.repository", () => ({
  FeaturesRepository: class {
    checkIfFeatureIsEnabledGlobally = async () => false;
    checkIfUserHasFeatureNonHierarchical = async () => false;
  },
}));

const fetchMock = vi.fn();
const useKey = (byte: number) =>
  vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_K1", Buffer.alloc(32, byte).toString("base64"));

const createUnderAnotherKey = async (type: string) => {
  useKey(1);
  vi.stubEnv("CALCOM_KEYRING_CREDENTIALS_CURRENT", "K1");
  const row = await prismaMock.credential.create({
    data: {
      type,
      userId: 1,
      invalid: false,
      ...toStoredCredentialKey({
        type,
        key: { access_token: "access", refresh_token: "refresh", expiry_date: 1, expires_in: 1 },
      }),
    },
  });
  useKey(2);
  return { ...row, delegatedTo: null, user: null } as unknown as CredentialForCalendarService;
};

const loadRow = (id: number) => prismaMock.credential.findUniqueOrThrow({ where: { id } });

const event = {
  type: "meeting",
  uid: "uid",
  title: "Meeting",
  startTime: "2030-01-01T10:00:00Z",
  endTime: "2030-01-01T10:30:00Z",
  organizer: { name: "Host", email: "host@example.com", timeZone: "UTC", language: { translate: String } },
  attendees: [],
} as unknown as CalendarEvent;

describe.each(["google_calendar", "zoho_calendar"])("%s encrypted under a lost key", (type) => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const expectUntouched = async (before: Awaited<ReturnType<typeof loadRow>>) => {
    expect(fetchMock).not.toHaveBeenCalled();
    expect(googleClient).not.toHaveBeenCalled();
    expect(googleCalendarApi).not.toHaveBeenCalled();
    const after = await loadRow(before.id);
    expect(after).toEqual(before);
    expect(after.invalid).toBe(false);
  };

  it("fails slots closed for a selected calendar", async () => {
    const credential = await createUnderAnotherKey(type);
    const before = await loadRow(credential.id);
    const selected = { credentialId: credential.id, externalId: "cal", integration: type, userId: 1 };

    await expect(
      getCalendarsEvents(
        [credential],
        "2030-01-01T00:00:00Z",
        "2030-01-02T00:00:00Z",
        [selected as SelectedCalendar],
        "slots"
      )
    ).rejects.toThrow("Unable to read the key");

    await expectUntouched(before);
  });

  it("reports that creating and updating an event failed", async () => {
    const credential = await createUnderAnotherKey(type);
    const before = await loadRow(credential.id);

    await expect(createEvent(credential, event)).resolves.toMatchObject({ success: false });
    await expect(updateEvent(credential, event, "booking-ref", "cal")).resolves.toMatchObject({
      success: false,
    });

    await expectUntouched(before);
  });
});
