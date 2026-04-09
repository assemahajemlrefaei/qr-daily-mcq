import { NextRequest, NextResponse } from "next/server";

import { saveFeedback } from "@/lib/store";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { sessionId?: string; emoji?: string } | null;
  const sessionId = body?.sessionId?.trim();
  const emoji = body?.emoji?.trim();

  if (!sessionId || !emoji) {
    return NextResponse.json({ error: "sessionId and emoji are required." }, { status: 400 });
  }

  try {
    return NextResponse.json(await saveFeedback(sessionId, emoji));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to save feedback." },
      { status: 400 }
    );
  }
}
