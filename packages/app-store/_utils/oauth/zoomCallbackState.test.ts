import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler from "../../zoomvideo/api/callback";
import { issueState, mockRequest, REJECTED_STATES, USER_ID } from "./callbackStateFixtures";
import createOAuthAppCredential from "./createOAuthAppCredential";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  create: vi.fn(),
  findMany: vi.fn(),
  deleteMany: vi.fn(),
  getZoomAppKeys: vi.fn(),
}));

vi.mock("@calcom/prisma", () => {
  const prisma = {
    credential: { create: mocks.create, findMany: mocks.findMany, deleteMany: mocks.deleteMany },
  };
  return { default: prisma, prisma };
});
vi.mock("../../zoomvideo/lib", () => ({ getZoomAppKeys: mocks.getZoomAppKeys }));
vi.mock("../throwIfNotHaveAdminAccessToTeam", () => ({ throwIfNotHaveAdminAccessToTeam: vi.fn() }));

async function callback(state: string | undefined, userId?: number | null) {
  const request = mockRequest(state === undefined ? { code: "abc" } : { code: "abc", state }, userId);
  await handler(request.req, request.res);
  return request;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXTAUTH_SECRET", "test-secret");
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.getZoomAppKeys.mockResolvedValue({ client_id: "id", client_secret: "secret" });
  mocks.fetch.mockResolvedValue(Response.json({ access_token: "token", expires_in: 3600 }));
  mocks.findMany.mockResolvedValue([]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("zoom callback", () => {
  it.each(REJECTED_STATES)("exchanges no code when the state is %s", async (_name, state) => {
    const { redirectUrl } = await callback(state());

    expect(redirectUrl()).toBe("/apps/zoom?error=oauth_state_invalid");
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it("exchanges no code without a session", async () => {
    const { status } = await callback(issueState(), null);

    expect(status()).toBe(401);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("connects with a valid state", async () => {
    const { redirectUrl } = await callback(issueState());

    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: "zoom_video", userId: USER_ID }),
    });
    expect(redirectUrl()).toBe("http://app.cal.local:3000/done");
  });
});

describe("createOAuthAppCredential", () => {
  it("still creates the row for an app whose state carries no nonce", async () => {
    const state = JSON.stringify({ returnTo: "/done", onErrorReturnTo: "", fromApp: true });

    await createOAuthAppCredential({ appId: "webex", type: "webex_video" }, {}, mockRequest({ state }).req);

    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: "webex_video", userId: USER_ID }),
    });
  });
});
