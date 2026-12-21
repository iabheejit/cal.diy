import { ErrorWithCode } from "@calcom/lib/errors";
import { convertErrorWithCodeToTRPCError } from "../lib/toTRPCError";
import { middleware } from "../trpc";

/**
 * Converts ErrorWithCode raised by lower layers into a TRPCError with the matching HTTP status.
 */
export const errorConversionMiddleware = middleware(async ({ next }) => {
  // tRPC v11 never throws from next(): a failing procedure comes back as { ok: false, error }, with the
  // original error wrapped as an INTERNAL_SERVER_ERROR whose `cause` is the thrown ErrorWithCode.
  const result = await next();
  if (!result.ok && result.error.cause instanceof ErrorWithCode) {
    throw convertErrorWithCodeToTRPCError(result.error.cause);
  }
  return result;
});
