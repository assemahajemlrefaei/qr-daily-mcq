import { NextRequest, NextResponse } from "next/server";

import { ADMIN_COOKIE_NAME, isAuthorizedAdminCookie } from "@/lib/admin";
import { deleteQuickFact, updateQuickFact } from "@/lib/store";

function requireAuthorized(request: NextRequest) {
  const cookieValue = request.cookies.get(ADMIN_COOKIE_NAME)?.value;

  if (!isAuthorizedAdminCookie(cookieValue)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return null;
}

function parseFactId(value: string) {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error("Invalid quick fact id.");
  }

  return parsed;
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ factId: string }> }) {
  const unauthorized = requireAuthorized(request);

  if (unauthorized) {
    return unauthorized;
  }

  try {
    const { factId } = await context.params;
    const body = (await request.json().catch(() => null)) as { quickFact?: unknown } | null;

    if (!body?.quickFact) {
      return NextResponse.json({ error: "quickFact payload is required." }, { status: 400 });
    }

    return NextResponse.json(await updateQuickFact(parseFactId(factId), body.quickFact));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to update quick fact." },
      { status: 400 }
    );
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ factId: string }> }) {
  const unauthorized = requireAuthorized(request);

  if (unauthorized) {
    return unauthorized;
  }

  try {
    const { factId } = await context.params;
    return NextResponse.json(await deleteQuickFact(parseFactId(factId)));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to delete quick fact." },
      { status: 400 }
    );
  }
}
