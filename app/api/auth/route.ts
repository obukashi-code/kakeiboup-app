import { NextResponse } from "next/server";
import { AUTH_COOKIE, AUTH_MAX_AGE, makeToken, safeEqual } from "@/lib/auth";

export async function POST(req: Request) {
  const pw = process.env.APP_PASSWORD;
  if (!pw) {
    return NextResponse.json({ error: "サーバーに APP_PASSWORD が設定されていません" }, { status: 500 });
  }

  let input = "";
  try {
    const body = await req.json();
    input = typeof body.password === "string" ? body.password : "";
  } catch {
    /* noop */
  }

  // 総当たり対策の簡易ディレイ
  await new Promise((r) => setTimeout(r, 400));

  if (!safeEqual(input, pw)) {
    return NextResponse.json({ error: "パスコードが違います" }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(AUTH_COOKIE, await makeToken(pw), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: AUTH_MAX_AGE,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(AUTH_COOKIE);
  return res;
}
