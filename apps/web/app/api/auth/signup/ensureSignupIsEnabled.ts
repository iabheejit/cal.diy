import process from "node:process";
import { findTokenByToken } from "@calcom/features/auth/signup/utils/token";
import { FeaturesRepository } from "@calcom/features/flags/features.repository";
import { HttpError } from "@calcom/lib/http-error";
import { prisma } from "@calcom/prisma";
import { signupSchema } from "@calcom/prisma/zod-utils";

export async function ensureSignupIsEnabled(body: Record<string, string>): Promise<void> {
  const { token } = signupSchema.pick({ token: true }).parse(body);

  const signupDisabled =
    process.env.NEXT_PUBLIC_DISABLE_SIGNUP === "true" ||
    (await new FeaturesRepository(prisma).checkIfFeatureIsEnabledGlobally("disable-signup"));
  if (!signupDisabled) return;

  // Email verification codes are stored in the same table and carry no team. Accepting one here would let
  // its holder register any address while sign-up is closed.
  if (token && (await findTokenByToken({ token })).teamId) return;

  throw new HttpError({ statusCode: 403, message: "Signup is disabled" });
}
