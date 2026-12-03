"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import EditSheet from "./EditSheet";
import { CATEGORIES, CATEGORY_STYLE, type Category } from "@/lib/categories";
import { downloadCsv, type CsvEncoding } from "@/lib/csv";
import {
  type Expense,
  loadExpenses,
  newId,
  saveExpenses,
  sortExpenses,
  todayLocal,
} from "@/lib/storage";

const yen = (n: number) => `¥${n.toLocaleString("ja-JP")}`;

function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function formatDay(date: string) {
  const d = new Date(`${date}T00:00:00`);
  const w = "日月火水木金土"[d.getDay()];
  return `${d.getMonth() + 1}/${d.getDate()}(${w})`;
}

export default function KakeiboApp() {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [month, setMonth] = useState(() => todayLocal().slice(0, 7));
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [justAdded, setJustAdded] = useState<Expense[]>([]);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setExpenses(sortExpenses(loadExpenses()));
    setLoaded(true);
  }, []);

  function commit(next: Expense[]) {
    const sorted = sortExpenses(next);
    setExpenses(sorted);
    saveExpenses(sorted);
  }

  const monthList = useMemo(() => expenses.filter((e) => e.date.startsWith(month)), [expenses, month]);
  const total = useMemo(() => monthList.reduce((s, e) => s + e.amount, 0), [monthList]);
  const byCategory = useMemo(() => {
    const map = new Map<Category, number>();
    for (const e of monthList) map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    return CATEGORIES.map((c) => ({ c, v: map.get(c) ?? 0 }))
      .filter((x) => x.v > 0)
      .sort((a, b) => b.v - a.v);
  }, [monthList]);
  const maxCat = byCategory[0]?.v ?? 0;

  async function send() {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: t, today: todayLocal() }),
      });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "解析に失敗しました");
      const now = Date.now();
      const added: Expense[] = (data.expenses as Omit<Expense, "id" | "createdAt">[]).map((e, i) => ({
        ...e,
        id: newId(),
        memo: t,
        createdAt: now + i,
      }));
      commit([...expenses, ...added]);
      setJustAdded(added);
      setText("");
      // 登録した月を表示
      setMonth(added[0].date.slice(0, 7));
      inputRef.current?.blur();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  function updateExpense(updated: Expense) {
    commit(expenses.map((e) => (e.id === updated.id ? updated : e)));
    setJustAdded((list) => list.map((e) => (e.id === updated.id ? updated : e)));
    setEditing(null);
  }

  function deleteExpense(id: string) {
    commit(expenses.filter((e) => e.id !== id));
    setJustAdded((list) => list.filter((e) => e.id !== id));
    setEditing(null);
  }

  async function exportCsv(enc: CsvEncoding, scope: "month" | "all") {
    setCsvOpen(false);
    const list = scope === "month" ? monthList : expenses;
    if (list.length === 0) {
      alert("出力するデータがありません");
      return;
    }
    const name = `kakeibo_${scope === "month" ? month : "all"}_${enc === "sjis" ? "sjis" : "utf8"}.csv`;
    await downloadCsv(list, enc, name);
  }

  const [y, m] = month.split("-");

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col">
      {/* ヘッダー */}
      <header className="pt-safe sticky top-0 z-20 bg-emerald-500 text-white shadow-sm">
        <div className="flex items-center justify-between px-4 py-3">
          <button
            onClick={() => setMonth(shiftMonth(month, -1))}
            className="h-10 w-10 rounded-full text-2xl active:bg-white/20"
            aria-label="前の月"
          >
            ‹
          </button>
          <div className="text-center">
            <div className="text-xs opacity-80">
              {y}年{Number(m)}月の支出
            </div>
            <div className="text-3xl font-bold tabular-nums">{yen(total)}</div>
          </div>
          <button
            onClick={() => setMonth(shiftMonth(month, 1))}
            className="h-10 w-10 rounded-full text-2xl active:bg-white/20"
            aria-label="次の月"
          >
            ›
          </button>
        </div>
      </header>

      <main className="flex-1 space-y-4 px-4 pb-40 pt-4">
        {/* 登録直後の確認カード */}
        {justAdded.length > 0 && (
          <section className="rounded-2xl border-2 border-emerald-400 bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-bold text-emerald-600">✅ 登録しました</h2>
              <button onClick={() => setJustAdded([])} className="px-2 text-sm text-stone-400">
                OK
              </button>
            </div>
            <ul className="space-y-2">
              {justAdded.map((e) => (
                <li key={e.id} className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{e.item}</div>
                    <div className="text-xs text-stone-500">
                      {formatDay(e.date)} ・{" "}
                      <span className={`rounded px-1.5 py-0.5 ${CATEGORY_STYLE[e.category].chip}`}>
                        {e.category}
                      </span>
                    </div>
                  </div>
                  <div className="font-bold tabular-nums">{yen(e.amount)}</div>
                  <button
                    onClick={() => setEditing(e)}
                    className="rounded-xl bg-stone-100 px-3 py-2 text-sm font-semibold active:bg-stone-200"
                  >
                    修正
                  </button>
                  <button
                    onClick={() => deleteExpense(e.id)}
                    className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600 active:bg-red-100"
                  >
                    取消
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* カテゴリ別 */}
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-stone-500">カテゴリ別</h2>
            <div className="relative">
              <button
                onClick={() => setCsvOpen((v) => !v)}
                className="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-600 active:bg-stone-200"
              >
                ⬇ CSV
              </button>
              {csvOpen && (
                <div className="absolute right-0 top-9 z-30 w-56 overflow-hidden rounded-2xl border border-stone-200 bg-white text-sm shadow-lg">
                  {(
                    [
                      ["sjis", "month", "今月分 Shift-JIS（Excel向け）"],
                      ["utf8", "month", "今月分 UTF-8"],
                      ["sjis", "all", "全期間 Shift-JIS"],
                      ["utf8", "all", "全期間 UTF-8"],
                    ] as const
                  ).map(([enc, scope, label]) => (
                    <button
                      key={`${enc}-${scope}`}
                      onClick={() => exportCsv(enc, scope)}
                      className="block w-full border-b border-stone-100 px-4 py-3 text-left last:border-0 active:bg-stone-100"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {byCategory.length === 0 ? (
            <p className="py-4 text-center text-sm text-stone-400">
              {loaded ? "この月の支出はまだありません" : "読み込み中…"}
            </p>
          ) : (
            <ul className="space-y-3">
              {byCategory.map(({ c, v }) => (
                <li key={c}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span>
                      {CATEGORY_STYLE[c].emoji} {c}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {yen(v)}
                      <span className="ml-1 text-xs font-normal text-stone-400">
                        {total ? Math.round((v / total) * 100) : 0}%
                      </span>
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-stone-100">
                    <div
                      className={`h-full rounded-full ${CATEGORY_STYLE[c].bar}`}
                      style={{ width: `${maxCat ? (v / maxCat) * 100 : 0}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 履歴 */}
        <section className="rounded-2xl bg-white shadow-sm">
          <h2 className="px-4 pb-2 pt-4 text-sm font-bold text-stone-500">履歴（タップで編集）</h2>
          {monthList.length === 0 ? (
            <p className="pb-6 pt-2 text-center text-sm text-stone-400">
              下の入力欄から話しかけて登録しましょう 🎤
            </p>
          ) : (
            <ul>
              {monthList.map((e) => (
                <li key={e.id}>
                  <button
                    onClick={() => setEditing(e)}
                    className="flex w-full items-center gap-3 border-t border-stone-100 px-4 py-3 text-left active:bg-stone-50"
                  >
                    <span className="text-2xl">{CATEGORY_STYLE[e.category].emoji}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{e.item}</span>
                      <span className="text-xs text-stone-400">
                        {formatDay(e.date)} ・ {e.category}
                      </span>
                    </span>
                    <span className="font-bold tabular-nums">{yen(e.amount)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      {/* 下部固定の入力エリア（親指ゾーン） */}
      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-md px-3 pt-3">
          {error && <p className="mb-2 px-1 text-sm text-red-600">⚠️ {error}</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="flex items-center gap-2"
          >
            <input
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              enterKeyHint="send"
              placeholder="🎤 例: スーパーで野菜と鶏肉 1480円"
              disabled={sending}
              className="min-w-0 flex-1 rounded-full border border-stone-300 bg-stone-50 px-5 py-3.5 outline-none focus:border-emerald-500 focus:bg-white disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              className="flex h-13 w-13 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-xl font-bold text-white shadow active:bg-emerald-600 disabled:bg-stone-300"
              aria-label="送信"
            >
              {sending ? (
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
              ) : (
                "↑"
              )}
            </button>
          </form>
          <p className="mt-1.5 px-2 text-center text-[11px] text-stone-400">
            キーボードのマイク🎤で話して送信 → AIが自動で記録します
          </p>
        </div>
      </div>

      {editing && (
        <EditSheet
          expense={editing}
          onSave={updateExpense}
          onDelete={deleteExpense}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
