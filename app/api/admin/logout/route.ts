import { NextResponse } from "next/server";

import { ADMIN_COOKIE_NAME } from "@/lib/admin";

export async function POST() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    expires: new Date(0),
    path: "/"
  });
  return response;
}
