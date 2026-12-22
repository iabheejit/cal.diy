import { ErrorWithCode } from "@calcom/lib/errors";
import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";
import { createCallerFactory, procedure, router } from "../trpc";
import { errorConversionMiddleware } from "./errorConversionMiddleware";

const guarded = procedure.use(errorConversionMiddleware);

const testRouter = router({
  badRequest: guarded.query(() => {
    throw ErrorWithCode.Factory.BadRequest("team_slug_reserved");
  }),
  forbidden: guarded.query(() => {
    throw ErrorWithCode.Factory.Forbidden("not_allowed");
  }),
  plainError: guarded.query(() => {
    throw new Error("boom");
  }),
  trpcError: guarded.query(() => {
    throw new TRPCError({ code: "NOT_FOUND", message: "missing" });
  }),
  ok: guarded.query(() => "fine"),
});

const caller = createCallerFactory(testRouter)({} as never);

async function errorOf(call: () => Promise<unknown>): Promise<TRPCError> {
  try {
    await call();
  } catch (e) {
    if (e instanceof TRPCError) return e;
    throw e;
  }
  throw new Error("expected the procedure to fail");
}

describe("errorConversionMiddleware", () => {
  it("turns ErrorWithCode BadRequest into a BAD_REQUEST TRPCError keeping the message", async () => {
    const error = await errorOf(() => caller.badRequest());
    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toBe("team_slug_reserved");
    expect(error.cause).toBeInstanceOf(ErrorWithCode);
  });

  it("maps other ErrorWithCode statuses too", async () => {
    const error = await errorOf(() => caller.forbidden());
    expect(error.code).toBe("FORBIDDEN");
  });

  it("leaves non-ErrorWithCode errors as INTERNAL_SERVER_ERROR", async () => {
    const error = await errorOf(() => caller.plainError());
    expect(error.code).toBe("INTERNAL_SERVER_ERROR");
  });

  it("passes TRPCErrors through unchanged", async () => {
    const error = await errorOf(() => caller.trpcError());
    expect(error.code).toBe("NOT_FOUND");
  });

  it("returns successful results untouched", async () => {
    await expect(caller.ok()).resolves.toBe("fine");
  });
});
