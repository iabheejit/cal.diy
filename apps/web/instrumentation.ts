import * as Sentry from "@sentry/nextjs";
import { type Instrumentation } from "next";

export async function register() {
  if (process.env.NODE_ENV === "production") {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN && process.env.NEXT_RUNTIME === "nodejs") {
      await import("./sentry.server.config");
    }
    if (process.env.NEXT_PUBLIC_SENTRY_DSN && process.env.NEXT_RUNTIME === "edge") {
      await import("./sentry.edge.config");
    }
    // Nested rather than an early return so the edge build drops these node-only calls
    if (process.env.NEXT_RUNTIME === "nodejs") {
      try {
        const { checkCredentialKeyring } = await import("@calcom/lib/crypto/credentialKey");
        const { mode, currentKid, kids } = checkCredentialKeyring();
        // console.info, because the default logger level hides info
        console.info(
          `Credential encryption: mode=${mode} current=${currentKid ?? "none"} keys=${kids.join(",") || "none"}`
        );
      } catch (error) {
        console.error(error instanceof Error ? error.message : "Credential keyring check failed");
        // Next keeps the server running after a throwing register(), so only exiting stops it
        process.exit(1);
      }
    }
  }
}

export const onRequestError: Instrumentation.onRequestError = (err, request, context) => {
  if (process.env.NODE_ENV === "production") {
    Sentry.captureRequestError(err, request, context);
  }
};
