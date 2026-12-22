import { ENCRYPTED_CREDENTIAL_TYPES } from "@calcom/lib/crypto/credentialKey";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type UpdateAppCredentialsOptions,
  updateAppCredentialsHandler,
} from "./updateAppCredentials.handler";

const prismaMock = vi.hoisted(() => ({
  credential: { findFirst: vi.fn(), update: vi.fn() },
}));

vi.mock("@calcom/prisma", () => ({ default: prismaMock, prisma: prismaMock }));

beforeEach(() => {
  vi.clearAllMocks();
});

const options = {
  ctx: { user: { id: 1 } },
  input: { credentialId: 5, key: { access_token: "replacement" } },
} as unknown as UpdateAppCredentialsOptions;

describe("updateAppCredentialsHandler", () => {
  it.each(ENCRYPTED_CREDENTIAL_TYPES)("refuses %s and writes nothing", async (type) => {
    prismaMock.credential.findFirst.mockResolvedValue({ id: 5, type, appId: "app", key: {} });

    await expect(updateAppCredentialsHandler(options)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(prismaMock.credential.update).not.toHaveBeenCalled();
  });

  it("still merges the key of other apps", async () => {
    prismaMock.credential.findFirst.mockResolvedValue({
      id: 5,
      type: "hitpay_payment",
      appId: "hitpay",
      key: { kept: "value" },
    });
    prismaMock.credential.update.mockResolvedValue({ id: 5 });

    await expect(updateAppCredentialsHandler(options)).resolves.toBe(true);
    expect(prismaMock.credential.update).toHaveBeenCalledWith({
      where: { id: 5 },
      data: { key: { kept: "value", access_token: "replacement" } },
    });
  });
});
