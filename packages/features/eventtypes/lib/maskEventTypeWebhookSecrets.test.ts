import { MembershipRole } from "@calcom/prisma/enums";
import { describe, expect, it } from "vitest";
import { maskEventTypeWebhookSecrets } from "./maskEventTypeWebhookSecrets";

const webhooks = [{ id: "w1", secret: "s3cret" }];

describe("maskEventTypeWebhookSecrets", () => {
  it("hides secrets from plain team members", () => {
    const result = maskEventTypeWebhookSecrets({
      webhooks,
      isTeamEvent: true,
      viewerRole: MembershipRole.MEMBER,
    });
    expect(result[0].secret).toBeNull();
  });

  it("hides secrets from viewers without any membership", () => {
    const result = maskEventTypeWebhookSecrets({ webhooks, isTeamEvent: true, viewerRole: null });
    expect(result[0].secret).toBeNull();
  });

  it.each([MembershipRole.ADMIN, MembershipRole.OWNER])("keeps secrets for %s", (role) => {
    const result = maskEventTypeWebhookSecrets({ webhooks, isTeamEvent: true, viewerRole: role });
    expect(result[0].secret).toBe("s3cret");
  });

  it("keeps secrets on personal event types", () => {
    const result = maskEventTypeWebhookSecrets({ webhooks, isTeamEvent: false, viewerRole: null });
    expect(result[0].secret).toBe("s3cret");
  });

  it("does not mutate the input", () => {
    maskEventTypeWebhookSecrets({ webhooks, isTeamEvent: true, viewerRole: MembershipRole.MEMBER });
    expect(webhooks[0].secret).toBe("s3cret");
  });
});
