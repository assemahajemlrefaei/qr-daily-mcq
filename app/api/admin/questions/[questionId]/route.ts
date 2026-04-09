import { NextRequest, NextResponse } from "next/server";

import { ADMIN_COOKIE_NAME, isAuthorizedAdminCookie } from "@/lib/admin";
import { deleteQuestion, setQuestionArchived, updateQuestion } from "@/lib/store";

function requireAuthorized(request: NextRequest) {
  const cookieValue = request.cookies.get(ADMIN_COOKIE_NAME)?.value;

  if (!isAuthorizedAdminCookie(cookieValue)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return null;
}

function parseQuestionId(value: string) {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error("Invalid question id.");
  }

  return parsed;
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ questionId: string }> }
) {
  const unauthorized = requireAuthorized(request);

  if (unauthorized) {
    return unauthorized;
  }

  try {
    const { questionId } = await context.params;
    const id = parseQuestionId(questionId);
    const body = (await request.json().catch(() => null)) as
      | { action?: "edit" | "archive"; question?: unknown; archived?: boolean }
      | null;

    if (body?.action === "archive") {
      if (typeof body.archived !== "boolean") {
        return NextResponse.json({ error: "archived must be a boolean." }, { status: 400 });
      }

      return NextResponse.json(await setQuestionArchived(id, body.archived));
    }

    if (body?.action === "edit") {
      if (!body.question) {
        return NextResponse.json({ error: "question payload is required." }, { status: 400 });
      }

      return NextResponse.json(await updateQuestion(id, body.question));
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to update question." },
      { status: 400 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ questionId: string }> }
) {
  const unauthorized = requireAuthorized(request);

  if (unauthorized) {
    return unauthorized;
  }

  try {
    const { questionId } = await context.params;
    return NextResponse.json(await deleteQuestion(parseQuestionId(questionId)));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to delete question." },
      { status: 400 }
    );
  }
}
