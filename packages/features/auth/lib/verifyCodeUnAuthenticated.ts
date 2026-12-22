import { createHash } from "node:crypto";
import process from "node:process";
import { checkIpRateLimitAndThrowError } from "@calcom/lib/checkIpRateLimitAndThrowError";
import { checkRateLimitAndThrowError } from "@calcom/lib/checkRateLimitAndThrowError";
import type { getRateLimitClientIp } from "@calcom/lib/getRateLimitClientIp";
import { hashEmail } from "@calcom/lib/server/PiiHasher";
import { totpRawCheck } from "@calcom/lib/totp";

export const verifyCodeUnAuthenticated = async (
  email: string,
  code: string,
  request?: Parameters<typeof getRateLimitClientIp>[0]
) => {
  if (!email || !code) {
    throw new Error("Email and code are required");
  }

  // The per-email key below is caller-chosen, so on its own a client could mint unlimited keys. The
  // per-IP check comes first and is roomy ("common") so a shared office is not locked out; with no
  // usable client IP it is skipped rather than sharing one bucket among everyone.
  if (request) {
    await checkIpRateLimitAndThrowError({
      request,
      identifierPrefix: "emailVerifyCodeIp",
      rateLimitingType: "common",
    });
  }

  // Accepted risk: keyed on the email alone, so a stranger who knows an address can use up its
  // attempts for a minute. That is the price of capping guesses at a 6-digit code per address.
  // Lowercased because each spelling has its own valid code, so case variants would each get fresh guesses.
  await checkRateLimitAndThrowError({
    rateLimitingType: "core",
    identifier: `emailVerifyCode:${hashEmail(email.toLowerCase())}`,
  });

  const secret = createHash("md5")
    .update(email + (process.env.CALENDSO_ENCRYPTION_KEY || ""))
    .digest("hex");

  const isValidToken = totpRawCheck(code, secret, { step: 900 });

  if (!isValidToken) {
    throw new Error("Invalid verification code");
  }

  return true;
};
