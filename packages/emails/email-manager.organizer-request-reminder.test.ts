// @vitest-environment node
import type { CalendarEvent } from "@calcom/types/Calendar";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendOrganizerRequestReminderEmail } from "./email-manager";
import { EmailNotSentError } from "./lib/deliverOrThrow";

const sendMail = vi.hoisted(() => vi.fn());

vi.mock("nodemailer", () => ({ createTransport: () => ({ sendMail }) }));
vi.mock("@calcom/prisma", () => ({ prisma: {} }));
vi.mock("@calcom/features/flags/features.repository", () => ({
  FeaturesRepository: class {
    async checkIfFeatureIsEnabledGlobally() {
      return false;
    }
  },
}));
vi.mock("@calcom/lib/serverConfig", () => ({
  serverConfig: { transport: { host: "smtp.example.com" }, from: "app@example.com" },
}));
vi.mock("./src/renderEmail", () => ({ default: async () => "<p>reminder</p>" }));
vi.mock("@calcom/lib/getReplyToHeader", () => ({ getReplyToHeader: () => ({}) }));

const t = (key: string) => key;
const event = {
  type: "Intro call",
  title: "Intro call",
  startTime: "2027-01-05T10:00:00.000Z",
  endTime: "2027-01-05T10:30:00.000Z",
  organizer: {
    name: "Organizer",
    email: "organizer@example.com",
    timeZone: "UTC",
    language: { translate: t, locale: "en" },
  },
  attendees: [
    {
      name: "Guest",
      email: "guest@example.com",
      timeZone: "UTC",
      language: { translate: t, locale: "en" },
    },
  ],
} as unknown as CalendarEvent;

describe("sendOrganizerRequestReminderEmail", () => {
  beforeEach(() => {
    sendMail.mockReset();
    vi.stubEnv("INTEGRATION_TEST_MODE", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("resolves once the mail server takes the message", async () => {
    sendMail.mockResolvedValue({});

    await expect(sendOrganizerRequestReminderEmail(event)).resolves.toBeUndefined();

    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("rejects with the mail server's codes when sending fails", async () => {
    sendMail.mockRejectedValue(
      Object.assign(new Error("no such user"), { code: "EENVELOPE", responseCode: 550 })
    );

    const sending = sendOrganizerRequestReminderEmail(event);

    await expect(sending).rejects.toBeInstanceOf(EmailNotSentError);
    await expect(sending).rejects.toMatchObject({ code: "EENVELOPE", responseCode: 550 });
  });
});
