"use client";

import { useState } from "react";

export default function LoginPage() {
  const [pw, setPw] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!pw || loading) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pw }),
      });
      if (res.ok) {
        window.location.replace("/");
        return;
      }
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "認証に失敗しました");
      setPw("");
    } catch {
      setError("通信エラーが発生しました");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="pt-safe flex min-h-dvh flex-col items-center justify-center px-8">
      <div className="mb-8 text-center">
        <div className="mb-3 text-5xl">🔒</div>
        <h1 className="text-xl font-bold">声で家計簿</h1>
        <p className="mt-1 text-sm text-stone-500">パスコードを入力してください</p>
      </div>
      <form onSubmit={submit} className="w-full max-w-xs space-y-4">
        <input
          type="password"
          inputMode="text"
          autoComplete="current-password"
          autoFocus
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-4 text-center text-lg tracking-widest outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200"
          placeholder="••••"
        />
        {error && <p className="text-center text-sm text-red-600">{error}</p>}
        <button
          type="submit"
          disabled={loading || !pw}
          className="w-full rounded-2xl bg-emerald-500 py-4 text-lg font-bold text-white active:bg-emerald-600 disabled:opacity-50"
        >
          {loading ? "確認中…" : "ひらく"}
        </button>
      </form>
    </main>
  );
}
