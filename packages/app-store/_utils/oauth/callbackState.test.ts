import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import closecom from "../../closecom/api/callback";
import feishu from "../../feishucalendar/api/callback";
import hubspotCallback from "../../hubspot/api/callback";
import intercom from "../../intercom/api/callback";
import jelly from "../../jelly/api/callback";
import lark from "../../larkcalendar/api/callback";
import lyra from "../../lyra/api/callback";
import nextcloudtalk from "../../nextcloudtalk/api/callback";
import office365calendar from "../../office365calendar/api/callback";
import office365video from "../../office365video/api/callback";
import pipedrive from "../../pipedrive-crm/api/callback";
import salesforce from "../../salesforce/api/callback";
import zohoBigin from "../../zoho-bigin/api/callback";
import zohocrm from "../../zohocrm/api/callback";
import { issueState, mockRequest, REJECTED_STATES } from "./callbackStateFixtures";

// Every way these callbacks can send the code to a provider
const exchange = vi.hoisted(() => vi.fn());

vi.mock("axios", () => ({ default: Object.assign(exchange, { post: exchange }) }));
vi.mock("@hubspot/api-client", () => ({
  Client: class {
    oauth = { tokensApi: { createToken: exchange } };
  },
}));
vi.mock("@jsforce/jsforce-node", () => ({
  default: {
    Connection: class {
      oauth2 = { requestToken: exchange };
    },
  },
}));
vi.mock("@calcom/prisma", () => ({ default: {}, prisma: {} }));
vi.mock("../getAppKeysFromSlug", () => ({
  default: vi.fn().mockResolvedValue({
    client_id: "id",
    client_secret: "secret",
    consumer_key: "id",
    consumer_secret: "secret",
    nextcloudTalkHost: "https://cloud.example.com",
  }),
}));
vi.mock("../../lyra/lib", () => ({
  getLyraAppKeys: vi.fn().mockResolvedValue({ client_id: "id", client_secret: "secret" }),
  LYRA_API_URL: "https://lyra.example.com",
}));
vi.mock("../../pipedrive-crm/lib/getPipedriveAppKeys", () => ({
  getPipedriveAppKeys: vi.fn().mockResolvedValue({ client_id: "id", client_secret: "secret" }),
}));
vi.mock("../../feishucalendar/lib/AppAccessToken", () => ({
  getAppAccessToken: vi.fn().mockResolvedValue("app"),
}));
vi.mock("../../larkcalendar/lib/AppAccessToken", () => ({
  getAppAccessToken: vi.fn().mockResolvedValue("app"),
}));

type Handler = (req: NextApiRequest, res: NextApiResponse) => unknown;
const callbacks: [string, Handler][] = [
  ["closecom", closecom],
  ["feishu-calendar", feishu],
  ["hubspot", hubspotCallback],
  ["intercom", intercom],
  ["jelly", jelly],
  ["lark-calendar", lark],
  ["lyra", lyra],
  ["nextcloudtalk", nextcloudtalk],
  ["office365-calendar", office365calendar],
  ["msteams", office365video],
  ["pipedrive-crm", pipedrive],
  ["salesforce", salesforce],
  ["zoho-bigin", zohoBigin],
  ["zohocrm", zohocrm],
];

describe.each(callbacks)("%s callback", (slug, handler) => {
  const callback = async (state: string | undefined, userId?: number | null) => {
    const request = mockRequest(
      { code: "abc", "accounts-server": "https://accounts.zoho.com", ...(state && { state }) },
      userId
    );
    await handler(request.req, request.res);
    return request;
  };

  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_SECRET", "test-secret");
    vi.stubGlobal("fetch", exchange);
    exchange.mockReset().mockRejectedValue(new Error("stop after the exchange"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each(REJECTED_STATES)("exchanges no code when the state is %s", async (_name, state) => {
    const { redirectUrl } = await callback(state());

    expect(redirectUrl()).toBe(`/apps/${slug}?error=oauth_state_invalid`);
    expect(exchange).not.toHaveBeenCalled();
  });

  it("exchanges no code without a session", async () => {
    const { status } = await callback(issueState(), null);

    expect(status()).toBeGreaterThanOrEqual(400);
    expect(exchange).not.toHaveBeenCalled();
  });

  it("exchanges the code with a valid state", async () => {
    await callback(issueState()).catch(() => undefined);

    expect(exchange).toHaveBeenCalled();
  });
});
