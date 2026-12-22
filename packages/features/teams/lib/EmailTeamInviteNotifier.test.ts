import { ErrorWithCode } from "@calcom/lib/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EmailTeamInviteNotifier } from "./EmailTeamInviteNotifier";

const mocks = vi.hoisted(() => ({ send: vi.fn(), getTranslation: vi.fn() }));

vi.mock("@calcom/emails/organization-email-service", () => ({ sendTeamInviteEmail: mocks.send }));
vi.mock("@calcom/i18n/server", () => ({ getTranslation: mocks.getTranslation }));

const notification = {
  to: "new@example.com",
  teamName: "Acme",
  inviterName: "Owner",
  joinLink: "https://cal.test/signup?token=s3cr3ttoken",
  isExistingUser: false,
  locale: "en",
};

describe("EmailTeamInviteNotifier", () => {
  beforeEach(() => {
    mocks.send.mockReset();
    mocks.getTranslation.mockReset();
  });

  it("resolves when the email is sent", async () => {
    await expect(new EmailTeamInviteNotifier().sendInvite(notification)).resolves.toBeUndefined();
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ joinLink: notification.joinLink }));
  });

  it.each([
    ["send"],
    ["getTranslation"],
  ] as const)("turns a %s failure into a stable code without the original error", async (failing) => {
    mocks[failing].mockRejectedValue(new Error(`550 refused ${notification.joinLink}`));

    const failure = await new EmailTeamInviteNotifier()
      .sendInvite(notification)
      .catch((error: ErrorWithCode) => error);

    expect(failure).toBeInstanceOf(ErrorWithCode);
    expect(failure).toMatchObject({ message: "team_invite_email_failed", code: "internal_server_error" });
    expect((failure as ErrorWithCode).cause).toBeUndefined();
    expect((failure as ErrorWithCode).data).toBeUndefined();
  });
});
