import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkSMSRateLimit } from "./smsLockState";

const prismaMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), update: vi.fn() },
  team: { findUnique: vi.fn(), update: vi.fn() },
}));
vi.mock("@calcom/prisma", () => ({ prisma: prismaMock }));
vi.mock("@calcom/prisma/enums", () => ({
  SMSLockState: { LOCKED: "LOCKED", REVIEW_NEEDED: "REVIEW_NEEDED" },
}));

const rateLimit = vi.hoisted(() => vi.fn());
vi.mock("./rateLimit", () => ({ rateLimiter: () => rateLimit }));

const exceeded = { success: false, limit: 50, remaining: 0, reset: 0 };

describe("checkSMSRateLimit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.team.findUnique.mockResolvedValue(null);
  });

  it("does nothing to accounts while under the limit", async () => {
    rateLimit.mockResolvedValue({ success: true });
    await checkSMSRateLimit({ identifier: "sms:user:7" });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("locks the user named by an sms:user: identifier", async () => {
    rateLimit.mockResolvedValue(exceeded);
    await checkSMSRateLimit({ identifier: "sms:user:7" });
    expect(prismaMock.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { smsLockState: "LOCKED" } })
    );
  });

  it("locks the team named by an sms:team: identifier", async () => {
    rateLimit.mockResolvedValue(exceeded);
    await checkSMSRateLimit({ identifier: "sms:team:9" });
    expect(prismaMock.team.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { smsLockState: "LOCKED" } })
    );
  });

  it.each([
    "handleSendingSMS:org-user-12",
    "handleSendingSMS:user-abcdef",
    "sms:user:",
    "sms:team:abc",
  ])("does not query or lock anything for the unmatched identifier %s", async (identifier) => {
    rateLimit.mockResolvedValue(exceeded);
    await expect(checkSMSRateLimit({ identifier })).resolves.toBeUndefined();
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(prismaMock.team.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.team.update).not.toHaveBeenCalled();
  });
});
