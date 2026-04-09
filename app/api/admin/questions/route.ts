import { NextRequest, NextResponse } from "next/server";

import { ADMIN_COOKIE_NAME, isAuthorizedAdminCookie } from "@/lib/admin";
import { getAdminQuestions, uploadQuestions } from "@/lib/store";

function isAuthorized(request: NextRequest) {
  const cookieValue = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  return isAuthorizedAdminCookie(cookieValue);
}

export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return NextResponse.json({ questions: await getAdminQuestions() });
}

export async function POST(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { questions?: unknown[] } | null;

  if (!body?.questions || !Array.isArray(body.questions) || body.questions.length === 0) {
    return NextResponse.json({ error: "questions must be a non-empty array." }, { status: 400 });
  }

  try {
    return NextResponse.json(await uploadQuestions(body.questions));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to upload questions." },
      { status: 400 }
    );
  }
}
