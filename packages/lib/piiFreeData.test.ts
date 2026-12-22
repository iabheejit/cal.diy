import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getLoggableError,
  getPiiFreeCredential,
  getPiiFreeEventResult,
  getPiiFreeReference,
  getPiiFreeUser,
} from "./piiFreeData";

const credential = {
  id: 1,
  type: "google_calendar",
  key: { access_token: "sentinel-access", refresh_token: "sentinel-refresh" },
  encryptedKey: "sentinel-encrypted",
};

describe("getPiiFreeCredential", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(["test", "development", "production"])("masks key and encryptedKey in %s", (nodeEnv) => {
    vi.stubEnv("NODE_ENV", nodeEnv);

    const result = getPiiFreeCredential(credential);

    expect(result).toMatchObject({ id: 1, type: "google_calendar" });
    expect(result.key).toBe("PiiFree:true");
    expect(result.encryptedKey).toBe("PiiFree:true");
    expect(JSON.stringify(result)).not.toContain("sentinel");
  });

  it("drops everything else that was loaded with the credential", () => {
    const result = getPiiFreeCredential({ ...credential, user: { email: "sentinel@example.com" } } as never);

    expect(result).not.toHaveProperty("user");
    expect(JSON.stringify(result)).not.toContain("sentinel");
  });

  it("reports absent values", () => {
    expect(getPiiFreeCredential({ id: 1 })).toMatchObject({
      key: "PiiFree:false",
      encryptedKey: "PiiFree:false",
    });
  });

  it("masks credentials nested in a user", () => {
    expect(JSON.stringify(getPiiFreeUser({ credentials: [credential] }))).not.toContain("sentinel");
  });
});

describe("getLoggableError", () => {
  it("drops the request a provider error carries", () => {
    const error = Object.assign(new Error("Backend Error"), {
      code: 500,
      config: { headers: { Authorization: "Bearer sentinel" } },
    });

    expect(getLoggableError(error)).toEqual({ code: 500, message: "Backend Error" });
  });

  it("keeps a rejection that is not an object", () => {
    expect(getLoggableError("timed out")).toEqual({ message: "timed out" });
  });
});

it("reduces an event result to what identifies the failure", () => {
  const result = getPiiFreeEventResult({
    type: "google_calendar",
    appName: "google-calendar",
    success: false,
    uid: "uid",
    credentialId: 1,
    calError: "quota",
    calWarnings: ["sentinel"],
    createdEvent: { password: "sentinel" },
  });

  expect(result).toEqual({
    type: "google_calendar",
    appName: "google-calendar",
    success: false,
    uid: "uid",
    credentialId: 1,
    calError: "quota",
  });
});

it("reduces a booking reference to its type and uid", () => {
  expect(
    getPiiFreeReference({ type: "zoom_video", uid: "uid", meetingPassword: "sentinel" } as never)
  ).toEqual({ type: "zoom_video", uid: "uid" });
});
