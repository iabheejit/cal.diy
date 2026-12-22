import { createMocks } from "node-mocks-http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeOAuthState } from "./encodeOAuthState";
import { requireOAuthState } from "./requireOAuthState";

type Mocks = ReturnType<typeof createMocks>;
type Req = Parameters<typeof requireOAuthState>[0];
type Res = Parameters<typeof requireOAuthState>[1];

const baseState = { returnTo: "/ok", onErrorReturnTo: "/err", fromApp: true };

function request(state: string | undefined, userId = 1) {
  const { req, res }: Mocks = createMocks({ query: state === undefined ? {} : { state } });
  const nextReq = req as unknown as Req;
  nextReq.session = { user: { id: userId } } as Req["session"];
  return { req: nextReq, res: res as unknown as Res, redirectUrl: () => res._getRedirectUrl() };
}

const issueState = (userId = 1) => encodeOAuthState(request(JSON.stringify(baseState), userId).req) as string;

describe("requireOAuthState", () => {
  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_SECRET", "test-secret");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns a state issued for the signed-in user", () => {
    const { req, res, redirectUrl } = request(issueState());

    expect(requireOAuthState(req, res, "zoom")).toMatchObject(baseState);
    expect(redirectUrl()).toBe("");
  });

  it.each([
    ["missing", undefined],
    ["malformed JSON", "{not json"],
    ["JSON null", "null"],
    ["a JSON string", '"text"'],
    ["without a nonce", JSON.stringify(baseState)],
    ["tampered", JSON.stringify({ ...baseState, nonce: "n", nonceHash: "00".repeat(32) })],
  ])("redirects to the app page when the state is %s", (_name, state) => {
    const { req, res, redirectUrl } = request(state);

    expect(requireOAuthState(req, res, "google-calendar")).toBeNull();
    expect(redirectUrl()).toBe("/apps/google-calendar?error=oauth_state_invalid");
  });

  it("rejects a state issued to another user", () => {
    const { req, res, redirectUrl } = request(issueState(2), 1);

    expect(requireOAuthState(req, res, "zohocalendar")).toBeNull();
    expect(redirectUrl()).toBe("/apps/zohocalendar?error=oauth_state_invalid");
  });
});
