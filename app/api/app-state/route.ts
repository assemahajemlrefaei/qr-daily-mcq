import { NextRequest, NextResponse } from "next/server";

import { ADMIN_COOKIE_NAME, isAuthorizedAdminCookie } from "@/lib/admin";
import { getAppState } from "@/lib/store";

export function GET(request: NextRequest) {
  const sessionId = request.nextUrl.searchParams.get("sessionId")?.trim();
  const trackVisit = request.nextUrl.searchParams.get("trackVisit") === "1";
  const isAdminVisit = isAuthorizedAdminCookie(request.cookies.get(ADMIN_COOKIE_NAME)?.value);

  if (!sessionId) {
    return NextResponse.json({ error: "sessionId is required." }, { status: 400 });
  }

  return NextResponse.json(getAppState(sessionId, trackVisit, isAdminVisit));
}
