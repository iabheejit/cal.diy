import { verifyCodeUnAuthenticated } from "@calcom/features/auth/lib/verifyCodeUnAuthenticated";
import { HttpError } from "@calcom/lib/http-error";
import type { ZVerifyCodeInputSchema } from "@calcom/prisma/zod-utils";
import { TRPCError } from "@trpc/server";

type VerifyTokenOptions = {
  input: ZVerifyCodeInputSchema;
  req?: Parameters<typeof verifyCodeUnAuthenticated>[2];
};

export const verifyCodeUnAuthenticatedHandler = async ({ input, req }: VerifyTokenOptions) => {
  const { email, code } = input;
  try {
    return await verifyCodeUnAuthenticated(email, code, req);
  } catch (error) {
    // Reported as invalid_code, a 429 would tell the visitor a correct code was wrong.
    if (error instanceof HttpError && error.statusCode === 429) throw error;
    throw new TRPCError({ code: "BAD_REQUEST", message: "invalid_code" });
  }
};
