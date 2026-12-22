import { ErrorWithCode } from "@calcom/lib/errors";
import { HttpError } from "@calcom/lib/http-error";
import { TRPCError } from "@trpc/server";
import { convertErrorWithCodeToTRPCError } from "../lib/toTRPCError";
import { middleware } from "../trpc";

/**
 * Converts ErrorWithCode raised by lower layers into a TRPCError with the matching HTTP status.
 * An HttpError with status 429 (thrown by checkRateLimitAndThrowError) becomes TOO_MANY_REQUESTS;
 * other HttpErrors are left alone to limit the blast radius.
 */
export const errorConversionMiddleware = middleware(async ({ next }) => {
  // tRPC v11 never throws from next(): a failing procedure comes back as { ok: false, error }, with the
  // original error wrapped as an INTERNAL_SERVER_ERROR whose `cause` is the thrown ErrorWithCode.
  const result = await next();
  if (!result.ok && result.error.cause instanceof ErrorWithCode) {
    throw convertErrorWithCodeToTRPCError(result.error.cause);
  }
  if (!result.ok && result.error.cause instanceof HttpError && result.error.cause.statusCode === 429) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: result.error.cause.message,
      cause: result.error.cause,
    });
  }
  return result;
});
