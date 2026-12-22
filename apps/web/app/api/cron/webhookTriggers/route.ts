import { handleWebhookScheduledTriggers } from "@calcom/features/webhooks/lib/handleWebhookScheduledTriggers";
import { isCronRequestAuthorized } from "@calcom/lib/server/isCronRequestAuthorized";
import prisma from "@calcom/prisma";
import { defaultResponderForAppDir } from "app/api/defaultResponderForAppDir";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

async function postHandler(req: NextRequest) {
  if (!isCronRequestAuthorized(req, { allowQueryKey: true })) {
    return NextResponse.json({ message: "Not authenticated" }, { status: 401 });
  }

  const summary = await handleWebhookScheduledTriggers(prisma);

  return NextResponse.json({ ok: true, ...summary });
}

export const POST = defaultResponderForAppDir(postHandler);
