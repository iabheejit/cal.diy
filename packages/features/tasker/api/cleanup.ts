import { isCronRequestAuthorized } from "@calcom/lib/server/isCronRequestAuthorized";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import tasker from "..";

export async function GET(request: NextRequest) {
  if (!isCronRequestAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }
  await tasker.cleanup();
  return NextResponse.json({ success: true });
}
