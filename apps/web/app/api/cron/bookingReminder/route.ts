import { sendPendingBookingReminders } from "@calcom/features/bookings/lib/sendPendingBookingReminders";
import { isCronRequestAuthorized } from "@calcom/lib/server/isCronRequestAuthorized";
import { defaultResponderForAppDir } from "app/api/defaultResponderForAppDir";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

async function postHandler(request: NextRequest) {
  if (!isCronRequestAuthorized(request, { allowQueryKey: true })) {
    return NextResponse.json({ message: "Not authenticated" }, { status: 401 });
  }

  const result = await sendPendingBookingReminders();

  return NextResponse.json(result, { status: result.failed ? 500 : 200 });
}

export const POST = defaultResponderForAppDir(postHandler);
