import type { serverConfig } from "@calcom/lib/serverConfig";

type Transport = (typeof serverConfig)["transport"];

export const EMAIL_SEND_DEADLINE_MS = 20_000;

// Nodemailer's own defaults run to minutes. These close a connection that the deadline has given up on.
const CONNECTION_LIMITS = {
  dnsTimeout: 10_000,
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 15_000,
};

export class EmailNotSentError extends Error {
  readonly code?: string;
  readonly responseCode?: number;

  // Only these two fields are copied: a mail server's reply can quote the message, links included.
  constructor(cause: unknown) {
    super("Email was not sent");
    this.name = "EmailNotSentError";
    if (typeof cause !== "object" || cause === null) return;
    if ("code" in cause && typeof cause.code === "string") this.code = cause.code;
    if ("responseCode" in cause && typeof cause.responseCode === "number") {
      this.responseCode = cause.responseCode;
    }
  }
}

export function withConnectionLimits(transport: Transport): Transport {
  if (typeof transport !== "string") return { ...CONNECTION_LIMITS, ...transport };
  if (!/^smtps?:/i.test(transport)) return transport;

  // createTransport ignores fields placed next to a `url`, so the limits have to be part of the URL.
  const queryStart = transport.indexOf("?");
  const existing = new URLSearchParams(queryStart === -1 ? "" : transport.slice(queryStart + 1));
  const additions = Object.entries(CONNECTION_LIMITS)
    .filter(([key]) => !existing.has(key))
    .map(([key, value]) => `${key}=${value}`);
  if (additions.length === 0) return transport;
  return `${transport}${queryStart === -1 ? "?" : "&"}${additions.join("&")}`;
}

// The nodemailer limits apply per stage and add up, so one deadline bounds the whole wait.
export async function withSendDeadline<T>(sending: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(Object.assign(new Error("Email deadline passed"), { code: "ETIMEDOUT" })),
      EMAIL_SEND_DEADLINE_MS
    );
  });
  try {
    return await Promise.race([sending, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
