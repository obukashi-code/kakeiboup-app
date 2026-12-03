// Edge(middleware) と Node(API Route) の両方で動くよう Web Crypto のみ使用
export const AUTH_COOKIE = "kakeibo_auth";
export const AUTH_MAX_AGE = 60 * 60 * 24 * 365; // 1年

/** APP_PASSWORD から導出した署名トークン。パスワードを変えると全端末が再ロックされる */
export async function makeToken(password: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("kakeibo-auth-v1"));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** 長さ差によるタイミング差も抑えた定数時間比較 */
export function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export async function isValidToken(token: string | undefined): Promise<boolean> {
  const pw = process.env.APP_PASSWORD;
  if (!pw || !token) return false;
  return safeEqual(token, await makeToken(pw));
}
