import { NextRequest, NextResponse } from "next/server";

import { submitAnswer } from "@/lib/store";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as
    | { sessionId?: string; selectedOptionIndex?: number }
    | null;
  const sessionId = body?.sessionId?.trim();

  if (!sessionId || typeof body?.selectedOptionIndex !== "number") {
    return NextResponse.json(
      { error: "sessionId and selectedOptionIndex are required." },
      { status: 400 }
    );
  }

  try {
    return NextResponse.json(await submitAnswer(sessionId, body.selectedOptionIndex));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to submit answer." },
      { status: 400 }
    );
  }
}
