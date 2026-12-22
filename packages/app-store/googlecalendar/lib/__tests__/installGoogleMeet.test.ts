import prismock from "@calcom/testing/lib/__mocks__/prisma";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installGoogleMeet } from "../installGoogleMeet";

const USER_ID = 1;

const createMeetApp = (enabled: boolean) =>
  prismock.app.create({
    data: { slug: "google-meet", dirName: "googlevideo", categories: ["conferencing"], enabled },
  });
const meetCredentials = () =>
  prismock.credential.findMany({ where: { userId: USER_ID, type: "google_video" } });

describe("installGoogleMeet", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await prismock.credential.deleteMany();
    await prismock.app.deleteMany();
  });

  it("installs Google Meet once", async () => {
    await createMeetApp(true);

    await installGoogleMeet(USER_ID);
    await installGoogleMeet(USER_ID);

    expect(await meetCredentials()).toEqual([
      expect.objectContaining({ userId: USER_ID, appId: "google-meet", key: {} }),
    ]);
  });

  it("does nothing while the Google Meet app is switched off or missing", async () => {
    await installGoogleMeet(USER_ID);
    await createMeetApp(false);
    await installGoogleMeet(USER_ID);

    expect(await meetCredentials()).toEqual([]);
  });

  it("does not fail the calendar connection when it cannot be saved", async () => {
    await createMeetApp(true);
    vi.spyOn(prismock.credential, "create").mockRejectedValueOnce(new Error("db down"));

    await expect(installGoogleMeet(USER_ID)).resolves.toBeUndefined();
  });
});
