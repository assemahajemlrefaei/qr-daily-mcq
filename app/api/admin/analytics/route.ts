import { NextRequest, NextResponse } from "next/server";

import { ADMIN_COOKIE_NAME, isAuthorizedAdminCookie } from "@/lib/admin";
import { getAnalytics, resetLearnerStats } from "@/lib/store";

export async function GET(request: NextRequest) {
  const cookieValue = request.cookies.get(ADMIN_COOKIE_NAME)?.value;

  if (!isAuthorizedAdminCookie(cookieValue)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return NextResponse.json(await getAnalytics());
}

export async function DELETE(request: NextRequest) {
  const cookieValue = request.cookies.get(ADMIN_COOKIE_NAME)?.value;

  if (!isAuthorizedAdminCookie(cookieValue)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return NextResponse.json(await resetLearnerStats());
}
