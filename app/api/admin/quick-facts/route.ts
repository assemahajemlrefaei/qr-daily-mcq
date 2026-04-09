import { NextRequest, NextResponse } from "next/server";

import { ADMIN_COOKIE_NAME, isAuthorizedAdminCookie } from "@/lib/admin";
import { createQuickFact, getQuickFacts } from "@/lib/store";

function isAuthorized(request: NextRequest) {
  const cookieValue = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  return isAuthorizedAdminCookie(cookieValue);
}

export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return NextResponse.json({ quickFacts: await getQuickFacts() });
}

export async function POST(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { quickFact?: unknown } | null;

  if (!body?.quickFact) {
    return NextResponse.json({ error: "quickFact payload is required." }, { status: 400 });
  }

  try {
    return NextResponse.json(await createQuickFact(body.quickFact));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to create quick fact." },
      { status: 400 }
    );
  }
}
