import { isCronRequestAuthorized } from "@calcom/lib/server/isCronRequestAuthorized";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { TaskProcessor } from "../task-processor";

async function handler(request: NextRequest) {
  if (!isCronRequestAuthorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const processor = new TaskProcessor();
  const summary = await processor.processQueue();
  return NextResponse.json({ success: !summary.errors, ...summary }, { status: summary.errors ? 500 : 200 });
}

export async function GET(request: NextRequest) {
  return await handler(request);
}

export async function POST(request: NextRequest) {
  return await handler(request);
}
