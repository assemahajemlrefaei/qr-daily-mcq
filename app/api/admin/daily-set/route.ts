import { NextRequest, NextResponse } from "next/server";

import { ADMIN_COOKIE_NAME, isAuthorizedAdminCookie } from "@/lib/admin";
import { getTodayDailySetAdminState, overrideTodayDailySet, restartClinicRotationFromBeginning } from "@/lib/store";

function isAuthorized(request: NextRequest) {
  const cookieValue = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  return isAuthorizedAdminCookie(cookieValue);
}

export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return NextResponse.json(await getTodayDailySetAdminState());
}

export async function PUT(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { questionIds?: number[] } | null;

  if (!body?.questionIds || !Array.isArray(body.questionIds)) {
    return NextResponse.json({ error: "questionIds must be an array." }, { status: 400 });
  }

  try {
    return NextResponse.json(await overrideTodayDailySet(body.questionIds.map((value) => Number(value))));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to update today's set." },
      { status: 400 }
    );
  }
}

export async function POST(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { action?: string } | null;

  if (body?.action !== "restart-from-beginning") {
    return NextResponse.json({ error: "Unsupported daily-set action." }, { status: 400 });
  }

  try {
    return NextResponse.json(await restartClinicRotationFromBeginning());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to restart the clinic curriculum." },
      { status: 400 }
    );
  }
}
