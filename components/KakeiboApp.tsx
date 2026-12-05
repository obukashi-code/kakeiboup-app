"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import EditSheet from "./EditSheet";
import { CategoryBreakdown, DailyChart, MonthlyTrend } from "./Charts";
import { CATEGORY_STYLE } from "@/lib/categories";
import { downloadCsv, type CsvEncoding } from "@/lib/csv";
import { useSpeech } from "@/lib/useSpeech";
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

function MicIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className={className}>
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8" />
    </svg>
  );
}

function KeyboardIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className={className}>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M9 15.5h6" />
    </svg>
  );
}

export default function KakeiboApp() {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [today, setToday] = useState(() => todayLocal());
  const [month, setMonth] = useState(() => todayLocal().slice(0, 7));
  const [text, setText] = useState("");
  const [textMode, setTextMode] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [justAdded, setJustAdded] = useState<Expense[]>([]);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const expensesRef = useRef<Expense[]>([]);
  expensesRef.current = expenses;

  useEffect(() => {
    setExpenses(sortExpenses(loadExpenses()));
    setLoaded(true);
  }, []);

  const commit = useCallback((next: Expense[]) => {
    const sorted = sortExpenses(next);
    setExpenses(sorted);
    saveExpenses(sorted);
  }, []);

  /** テキストをAIで解析して登録（音声・キーボード共通） */
  const submit = useCallback(
    async (raw: string) => {
      const t = raw.trim();
      if (!t) return false;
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
          return false;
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
        commit([...expensesRef.current, ...added]);
        setJustAdded(added);
        setMonth(added[0].date.slice(0, 7));
        if (navigator.vibrate) navigator.vibrate(30);
        return true;
      } catch (e) {
        setError(`${(e as Error).message}${t ? `（「${t}」）` : ""}`);
        return false;
      } finally {
        setSending(false);
      }
    },
    [commit],
  );

  const speech = useSpeech((heard) => {
    void submit(heard);
  });
  const listening = speech.status === "listening";
  const canSpeak = speech.status !== "unsupported";

  // 起動時・アプリに戻ってきた時に自動で聞き取りを開始
  const startRef = useRef(speech.start);
  startRef.current = speech.start;
  useEffect(() => {
    if (!loaded || !canSpeak) return;
    const autoStart = () => {
      setToday(todayLocal());
      if (document.visibilityState === "visible") startRef.current({ auto: true });
    };
    autoStart();
    document.addEventListener("visibilitychange", autoStart);
    return () => document.removeEventListener("visibilitychange", autoStart);
  }, [loaded, canSpeak]);

  // 編集・テキスト入力中は聞き取りを止める
  useEffect(() => {
    if ((editing || textMode) && listening) speech.cancel();
  }, [editing, textMode, listening, speech]);

  function onMicTap() {
    setError("");
    if (listening) speech.stop();
    else {
      setTextMode(false);
      speech.start();
    }
  }

  async function onTextSubmit() {
    if (!text.trim() || sending) return;
    if (await submit(text)) {
      setText("");
      inputRef.current?.blur();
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

  const monthList = useMemo(() => expenses.filter((e) => e.date.startsWith(month)), [expenses, month]);
  const total = useMemo(() => monthList.reduce((s, e) => s + e.amount, 0), [monthList]);
  const [y, m] = month.split("-").map(Number);
  const isCurrent = today.startsWith(month);
  // 今月は「先月の同じ日まで」と比べる（月の途中で比べても公平になるように）
  const prevTotal = useMemo(() => {
    const p = shiftMonth(month, -1);
    const limitDay = isCurrent ? today.slice(8, 10) : "31";
    return expenses
      .filter((e) => e.date.startsWith(p) && e.date.slice(8, 10) <= limitDay)
      .reduce((s, e) => s + e.amount, 0);
  }, [expenses, month, isCurrent, today]);
  const elapsedDays = isCurrent ? Number(today.slice(8, 10)) : new Date(y, m, 0).getDate();
  const dailyAvg = elapsedDays ? Math.round(total / elapsedDays) : 0;
  const diff = total - prevTotal;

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

  const showText = textMode || !canSpeak;

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col">
      {/* ヘッダー：今月の合計と指標 */}
      <header className="pt-safe sticky top-0 z-20 bg-emerald-500 text-white shadow-sm">
        <div className="flex items-center justify-between px-3 pt-2">
          <button
            onClick={() => setMonth(shiftMonth(month, -1))}
            className="h-10 w-10 rounded-full text-2xl active:bg-white/20"
            aria-label="前の月"
          >
            ‹
          </button>
          <div className="text-center">
            <div className="text-xs opacity-90">
              {y}年{m}月の支出
            </div>
            <div className="text-4xl font-bold tabular-nums leading-tight">{yen(total)}</div>
          </div>
          <button
            onClick={() => setMonth(shiftMonth(month, 1))}
            className="h-10 w-10 rounded-full text-2xl active:bg-white/20"
            aria-label="次の月"
          >
            ›
          </button>
        </div>
        <div className="flex justify-center gap-6 pb-3 pt-1 text-xs">
          <span>
            1日平均 <b className="tabular-nums">{yen(dailyAvg)}</b>
          </span>
          <span>
            {isCurrent ? "先月同日比" : "先月比"}{" "}
            <b className="tabular-nums">
              {prevTotal === 0 ? "—" : `${diff > 0 ? "▲" : diff < 0 ? "▼" : "±"}${yen(Math.abs(diff))}`}
            </b>
          </span>
        </div>
      </header>

      <main className="flex-1 space-y-4 px-4 pb-56 pt-4">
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
                    <div className="flex items-center gap-1 text-xs text-stone-500">
                      {formatDay(e.date)} ・
                      <span className="h-2 w-2 rounded-full" style={{ background: CATEGORY_STYLE[e.category].color }} />
                      {e.category}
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

        {monthList.length === 0 ? (
          <section className="rounded-2xl bg-white px-4 py-10 text-center shadow-sm">
            <div className="mb-2 text-4xl">🎤</div>
            <p className="text-sm text-stone-500">
              {loaded ? (
                <>
                  この月の支出はまだありません。
                  <br />
                  「スーパーで1480円」のように話しかけてください
                </>
              ) : (
                "読み込み中…"
              )}
            </p>
          </section>
        ) : (
          <>
            <section className="rounded-2xl bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-stone-500">何に使った？</h2>
                <CsvMenu open={csvOpen} setOpen={setCsvOpen} onPick={exportCsv} />
              </div>
              <CategoryBreakdown list={monthList} />
            </section>

            <section className="rounded-2xl bg-white p-4 shadow-sm">
              <h2 className="mb-1 text-sm font-bold text-stone-500">日別の支出</h2>
              <DailyChart list={monthList} month={month} today={today} />
            </section>
          </>
        )}

        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="mb-1 text-sm font-bold text-stone-500">月ごとの推移</h2>
          <MonthlyTrend all={expenses} month={month} />
        </section>

        {/* 履歴 */}
        {monthList.length > 0 && (
          <section className="rounded-2xl bg-white shadow-sm">
            <h2 className="px-4 pb-2 pt-4 text-sm font-bold text-stone-500">履歴（タップで編集）</h2>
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
                      <span className="flex items-center gap-1 text-xs text-stone-400">
                        {formatDay(e.date)} ・
                        <span className="h-2 w-2 rounded-full" style={{ background: CATEGORY_STYLE[e.category].color }} />
                        {e.category}
                      </span>
                    </span>
                    <span className="font-bold tabular-nums">{yen(e.amount)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      {/* 下部固定：音声入力（メイン）＋テキスト入力（予備） */}
      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-md px-4 pt-3">
          {error && <p className="mb-2 text-center text-sm text-red-600">⚠️ {error}</p>}

          {showText ? (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void onTextSubmit();
                }}
                className="flex items-center gap-2"
              >
                {canSpeak && (
                  <button
                    type="button"
                    onClick={onMicTap}
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-stone-100 text-stone-600 active:bg-stone-200"
                    aria-label="音声入力に戻る"
                  >
                    <MicIcon className="h-6 w-6" />
                  </button>
                )}
                <input
                  ref={inputRef}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  enterKeyHint="send"
                  placeholder="例: スーパーで野菜と鶏肉 1480円"
                  disabled={sending}
                  autoFocus={canSpeak}
                  className="min-w-0 flex-1 rounded-full border border-stone-300 bg-stone-50 px-5 py-3 outline-none focus:border-emerald-500 focus:bg-white disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-xl font-bold text-white active:bg-emerald-600 disabled:bg-stone-300"
                  aria-label="送信"
                >
                  {sending ? (
                    <span className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  ) : (
                    "↑"
                  )}
                </button>
              </form>
              {!canSpeak && (
                <p className="mt-1.5 text-center text-[11px] text-stone-400">
                  このブラウザは音声認識に未対応です。キーボードのマイク🎤で入力できます
                </p>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center">
              {/* 聞き取り中の文字・状態 */}
              <div className="mb-2 flex min-h-10 w-full items-center justify-center px-2 text-center">
                {sending ? (
                  <span className="text-sm text-stone-500">AIが解析中…</span>
                ) : listening ? (
                  speech.transcript ? (
                    <span className="text-base font-medium">「{speech.transcript}」</span>
                  ) : (
                    <span className="text-sm text-emerald-600">聞いています… 例「スーパーで1480円」</span>
                  )
                ) : speech.status === "denied" ? (
                  <span className="text-xs text-red-600">
                    マイクが許可されていません。iPhoneの設定で許可するか、⌨️で入力してください
                  </span>
                ) : (
                  <span className="text-sm text-stone-500">マイクをタップして話す</span>
                )}
              </div>

              <div className="relative flex w-full items-center justify-center">
                <button
                  type="button"
                  onClick={() => setTextMode(true)}
                  className="absolute left-2 flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-600 active:bg-stone-200"
                  aria-label="キーボードで入力"
                >
                  <KeyboardIcon className="h-6 w-6" />
                </button>

                <button
                  type="button"
                  onClick={onMicTap}
                  disabled={sending}
                  className={`relative flex h-20 w-20 items-center justify-center rounded-full text-white shadow-lg transition-colors disabled:bg-stone-300 ${
                    listening ? "bg-red-500" : "bg-emerald-500 active:bg-emerald-600"
                  }`}
                  aria-label={listening ? "聞き取りを終了して登録" : "話して登録"}
                >
                  {listening && <span className="absolute inset-0 animate-ping rounded-full bg-red-400 opacity-40" />}
                  {sending ? (
                    <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-white border-t-transparent" />
                  ) : (
                    <MicIcon className="relative h-9 w-9" />
                  )}
                </button>

                {listening && (
                  <button
                    type="button"
                    onClick={speech.cancel}
                    className="absolute right-2 h-12 rounded-full bg-stone-100 px-3 text-xs font-semibold text-stone-600 active:bg-stone-200"
                  >
                    やめる
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[11px] text-stone-400">話し終わると自動で登録されます</p>
            </div>
          )}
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

function CsvMenu({
  open,
  setOpen,
  onPick,
}: {
  open: boolean;
  setOpen: (f: (v: boolean) => boolean) => void;
  onPick: (enc: CsvEncoding, scope: "month" | "all") => void;
}) {
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-600 active:bg-stone-200"
      >
        ⬇ CSV
      </button>
      {open && (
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
              onClick={() => onPick(enc, scope)}
              className="block w-full border-b border-stone-100 px-4 py-3 text-left last:border-0 active:bg-stone-100"
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
