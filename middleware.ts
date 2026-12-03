import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, isValidToken } from "@/lib/auth";

export async function middleware(req: NextRequest) {
  const ok = await isValidToken(req.cookies.get(AUTH_COOKIE)?.value);
  if (ok) return NextResponse.next();

  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "ロックされています。再度パスコードを入力してください" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  // ロック画面・認証API・PWA用の静的リソースは除外
  matcher: [
    "/((?!login|api/auth|_next/static|_next/image|pwa-icon|manifest.webmanifest|favicon.ico).*)",
  ],
};
