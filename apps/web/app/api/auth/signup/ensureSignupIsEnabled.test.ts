import { HttpError } from "@calcom/lib/http-error";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { findTokenByToken, isFlagEnabled } = vi.hoisted(() => ({
  findTokenByToken: vi.fn(),
  isFlagEnabled: vi.fn(),
}));

vi.mock("@calcom/prisma", () => ({ prisma: {} }));
vi.mock("@calcom/features/auth/signup/utils/token", () => ({ findTokenByToken }));
vi.mock("@calcom/features/flags/features.repository", () => ({
  FeaturesRepository: class {
    checkIfFeatureIsEnabledGlobally = isFlagEnabled;
  },
}));

import { ensureSignupIsEnabled } from "./ensureSignupIsEnabled";

describe("ensureSignupIsEnabled", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    isFlagEnabled.mockResolvedValue(false);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("lets anyone sign up while sign-up is open", async () => {
    vi.stubEnv("NEXT_PUBLIC_DISABLE_SIGNUP", "");
    await expect(ensureSignupIsEnabled({})).resolves.toBeUndefined();
  });

  describe.each([
    ["the environment variable", "true", false],
    ["the feature flag", "", true],
  ])("when closed by %s", (_source, envValue, flag) => {
    beforeEach(() => {
      vi.stubEnv("NEXT_PUBLIC_DISABLE_SIGNUP", envValue);
      isFlagEnabled.mockResolvedValue(flag);
    });

    it("refuses a sign-up without an invite", async () => {
      await expect(ensureSignupIsEnabled({})).rejects.toMatchObject({ statusCode: 403 });
    });

    it("accepts a team invite", async () => {
      findTokenByToken.mockResolvedValue({
        id: 1,
        identifier: "a@acme.test",
        teamId: 7,
        expires: new Date(),
      });
      await expect(ensureSignupIsEnabled({ token: "invite" })).resolves.toBeUndefined();
    });

    it("refuses an email verification code", async () => {
      findTokenByToken.mockResolvedValue({
        id: 1,
        identifier: "a@acme.test",
        teamId: null,
        expires: new Date(),
      });
      await expect(ensureSignupIsEnabled({ token: "verify" })).rejects.toMatchObject({ statusCode: 403 });
    });

    it("refuses an unknown code", async () => {
      findTokenByToken.mockRejectedValue(new HttpError({ statusCode: 401, message: "Invalid Token" }));
      await expect(ensureSignupIsEnabled({ token: "made-up" })).rejects.toMatchObject({ statusCode: 401 });
    });
  });
});
