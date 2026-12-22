import type { NextApiRequest, NextApiResponse } from "next";
import { createMocks } from "node-mocks-http";
import { encodeOAuthState } from "./encodeOAuthState";

export const USER_ID = 1;

const baseState = { returnTo: "http://app.cal.local:3000/done", onErrorReturnTo: "", fromApp: true };

export function mockRequest(query: Record<string, string>, userId: number | null = USER_ID) {
  const { req, res } = createMocks({ method: "GET", query });
  const nextReq = req as unknown as NextApiRequest;
  nextReq.session = (userId === null ? null : { user: { id: userId } }) as NextApiRequest["session"];
  return {
    req: nextReq,
    res: res as unknown as NextApiResponse,
    status: () => res._getStatusCode(),
    redirectUrl: () => res._getRedirectUrl(),
  };
}

export function issueState(userId = USER_ID) {
  return encodeOAuthState(mockRequest({ state: JSON.stringify(baseState) }, userId).req);
}

/** Built lazily because signing needs NEXTAUTH_SECRET, which tests stub per case */
export const REJECTED_STATES: [string, () => string | undefined][] = [
  ["missing", () => undefined],
  ["malformed JSON", () => "{not json"],
  ["tampered", () => JSON.stringify({ ...JSON.parse(issueState()), nonceHash: "00".repeat(32) })],
  ["issued to another user", () => issueState(2)],
];
