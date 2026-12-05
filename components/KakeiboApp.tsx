"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import EditSheet from "./EditSheet";
import BulkBar from "./BulkBar";
import CalendarView from "./CalendarView";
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
  const [pendingCount, setPendingCount] = useState(0);
  const sending = pendingCount > 0;
  const [error, setError] = useState("");
  const [justAdded, setJustAdded] = useState<Expense[]>([]);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [showDiag, setShowDiag] = useState(false);
  const diagTaps = useRef<number[]>([]);
  const historyRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setExpenses(sortExpenses(loadExpenses()));
    setLoaded(true);
  }, []);

  /** 最新の状態を元に更新して保存（連続登録で同時に返ってきても取りこぼさない） */
  const mutate = useCallback((fn: (prev: Expense[]) => Expense[]) => {
    setExpenses((prev) => {
      const next = sortExpenses(fn(prev));
      saveExpenses(next);
      return next;
    });
  }, []);

  const showError = useCallback((msg: string) => {
    setError(msg);
    if (errorTimer.current) clearTimeout(errorTimer.current);
    errorTimer.current = setTimeout(() => setError(""), 6000);
  }, []);

  const showAdded = useCallback((added: Expense[]) => {
    setJustAdded((list) => [...added, ...list].slice(0, 3));
    if (addedTimer.current) clearTimeout(addedTimer.current);
    addedTimer.current = setTimeout(() => setJustAdded([]), 30000);
  }, []);

  /** テキストをAIで解析して登録（音声・キーボード共通） */
  const submit = useCallback(
    async (raw: string) => {
      const t = raw.trim();
      if (!t) return false;
      setPendingCount((n) => n + 1);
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
        mutate((prev) => [...prev, ...added]);
        showAdded(added);
        setError("");
        setMonth(added[0].date.slice(0, 7));
        if (navigator.vibrate) navigator.vibrate(30);
        return true;
      } catch (e) {
        showError(`${(e as Error).message}（「${t}」）`);
        return false;
      } finally {
        setPendingCount((n) => n - 1);
      }
    },
    [mutate, showAdded, showError],
  );

  const speech = useSpeech((heard) => {
    // 金額らしき言葉がない発話（周りの会話など）はAIに送らない＝無駄な料金を防ぐ
    if (!/[0-9０-９]|円|千|万|百/.test(heard)) {
      showError(`金額が聞き取れませんでした（「${heard}」）`);
      return;
    }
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
  const abortRef = useRef(speech.abort);
  abortRef.current = speech.abort;
  useEffect(() => {
    if (editing || textMode || selecting) abortRef.current();
  }, [editing, textMode, selecting]);

  function onMicTap() {
    setError("");
    if (listening) speech.stop();
    else {
      setTextMode(false);
      speech.start();
    }
  }

  async function onTextSubmit() {
    if (!text.trim()) return;
    const t = text;
    setText("");
    inputRef.current?.blur();
    if (!(await submit(t))) setText(t);
  }

  function updateExpense(updated: Expense) {
    mutate((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
    setJustAdded((list) => list.map((e) => (e.id === updated.id ? updated : e)));
    setEditing(null);
  }

  function deleteExpense(id: string) {
    mutate((prev) => prev.filter((e) => e.id !== id));
    setJustAdded((list) => list.filter((e) => e.id !== id));
    setEditing(null);
  }

  const monthList = useMemo(() => expenses.filter((e) => e.date.startsWith(month)), [expenses, month]);
  // 月を切り替えたら日付の選択は解除
  useEffect(() => setSelectedDay(null), [month]);
  // カレンダーで日付を選んでいればその日だけ、なければ月全体を履歴に表示
  const visibleList = useMemo(
    () => (selectedDay ? monthList.filter((e) => e.date === selectedDay) : monthList),
    [monthList, selectedDay],
  );
  const visibleTotal = visibleList.reduce((s, e) => s + e.amount, 0);

  function selectDay(day: string | null) {
    setSelectedDay(day);
    if (day) setTimeout(() => historyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  /* ── 複数選択（まとめて編集・削除） ── */
  const selectedIds = useMemo(() => visibleList.filter((e) => selected.has(e.id)).map((e) => e.id), [visibleList, selected]);
  const allSelected = visibleList.length > 0 && visibleList.every((e) => selected.has(e.id));

  function toggleSelect(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function exitSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  function bulkUpdate(patch: Partial<Pick<Expense, "category" | "date">>) {
    const ids = new Set(selectedIds);
    mutate((prev) => prev.map((e) => (ids.has(e.id) ? { ...e, ...patch } : e)));
    setJustAdded((list) => list.map((e) => (ids.has(e.id) ? { ...e, ...patch } : e)));
    exitSelecting();
  }

  function bulkDelete() {
    const ids = new Set(selectedIds);
    mutate((prev) => prev.filter((e) => !ids.has(e.id)));
    setJustAdded((list) => list.filter((e) => !ids.has(e.id)));
    exitSelecting();
  }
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

      <main className={`flex-1 space-y-4 px-4 pt-4 ${justAdded.length && !selecting ? "pb-80" : "pb-56"}`}>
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

        {/* カレンダー：日付をタップするとその日の支出だけを下の履歴に表示 */}
        {monthList.length > 0 && (
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="mb-2 text-sm font-bold text-stone-500">カレンダー（日付をタップして編集）</h2>
            <CalendarView list={monthList} month={month} today={today} selectedDay={selectedDay} onSelect={selectDay} />
          </section>
        )}

        {/* 履歴 */}
        {monthList.length > 0 && (
          <section ref={historyRef} className="scroll-mt-32 rounded-2xl bg-white shadow-sm">
            {selectedDay && (
              <div className="flex items-center justify-between rounded-t-2xl bg-emerald-50 px-4 py-2.5">
                <span className="text-sm font-bold text-emerald-700">
                  📅 {formatDay(selectedDay)}の支出 <span className="tabular-nums">{yen(visibleTotal)}</span>
                </span>
                <button
                  onClick={() => setSelectedDay(null)}
                  className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-stone-600 active:bg-stone-100"
                >
                  ✕ 月全体に戻す
                </button>
              </div>
            )}
            <div className="flex items-center justify-between px-4 pb-2 pt-3">
              <h2 className="text-sm font-bold text-stone-500">
                {selecting ? "タップで選択" : selectedDay ? "タップで編集" : "履歴（タップで編集）"}
              </h2>
              {!selecting && (
                <button
                  onClick={() => setSelecting(true)}
                  className="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-600 active:bg-stone-200"
                >
                  ☑ 選択して編集
                </button>
              )}
            </div>
            <ul>
              {visibleList.length === 0 && (
                <li className="border-t border-stone-100 px-4 py-6 text-center text-sm text-stone-400">この日の支出はありません</li>
              )}
              {visibleList.map((e) => {
                const isSel = selecting && selected.has(e.id);
                return (
                  <li
                    key={e.id}
                    className={`flex items-center border-t border-stone-100 ${isSel ? "bg-emerald-50" : ""}`}
                  >
                    <button
                      onClick={() => (selecting ? toggleSelect(e.id) : setEditing(e))}
                      className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-2 text-left active:bg-stone-50"
                      aria-pressed={selecting ? isSel : undefined}
                    >
                      {selecting ? (
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold ${
                            isSel ? "border-emerald-500 bg-emerald-500 text-white" : "border-stone-300"
                          }`}
                        >
                          {isSel ? "✓" : ""}
                        </span>
                      ) : (
                        <span className="text-2xl">{CATEGORY_STYLE[e.category].emoji}</span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{e.item}</span>
                        <span className="flex items-center gap-1 whitespace-nowrap text-xs text-stone-400">
                          {formatDay(e.date)} ・
                          <span className="h-2 w-2 rounded-full" style={{ background: CATEGORY_STYLE[e.category].color }} />
                          {e.category}
                        </span>
                      </span>
                      <span className="font-bold tabular-nums">{yen(e.amount)}</span>
                    </button>
                    {!selecting && <DeleteButton onConfirm={() => deleteExpense(e.id)} />}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>

      {/* 下部固定：選択中はまとめて操作バー／通常は登録結果（取消）＋音声入力＋テキスト入力 */}
      {selecting ? (
        <BulkBar
          count={selectedIds.length}
          allSelected={allSelected}
          onToggleAll={() => setSelected(allSelected ? new Set() : new Set(visibleList.map((e) => e.id)))}
          allLabel={selectedDay ? "この日を全選択" : "この月を全選択"}
          onCategory={(category) => bulkUpdate({ category })}
          onDate={(date) => bulkUpdate({ date })}
          onDelete={bulkDelete}
          onDone={exitSelecting}
        />
      ) : (
      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-md px-4 pt-3">
          {/* 登録直後：親指ですぐ取消・修正できるように入力欄のすぐ上に出す */}
          {justAdded.length > 0 && (
            <ul className="mb-2 space-y-1.5">
              {justAdded.map((e) => (
                <li
                  key={e.id}
                  className="flex items-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 py-1.5 pl-3 pr-1.5"
                >
                  <span className="text-emerald-600">✓</span>
                  <span className="min-w-0 flex-1 truncate text-sm">
                    <span className="font-semibold">{e.item}</span>
                    <span className="ml-1 text-xs text-stone-500">{e.category}</span>
                  </span>
                  <span className="text-sm font-bold tabular-nums">{yen(e.amount)}</span>
                  <button
                    onClick={() => setEditing(e)}
                    className="rounded-xl bg-white px-3 py-2 text-xs font-semibold active:bg-stone-100"
                  >
                    修正
                  </button>
                  <button
                    onClick={() => deleteExpense(e.id)}
                    className="rounded-xl bg-red-500 px-3 py-2 text-xs font-bold text-white active:bg-red-600"
                  >
                    取消
                  </button>
                </li>
              ))}
            </ul>
          )}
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
                  autoFocus={canSpeak}
                  className="min-w-0 flex-1 rounded-full border border-stone-300 bg-stone-50 px-5 py-3 outline-none focus:border-emerald-500 focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={!text.trim()}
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
                {listening && speech.transcript ? (
                  <span className="text-base font-medium">「{speech.transcript}」</span>
                ) : sending ? (
                  <span className="text-sm text-stone-500">
                    AIが解析中…{pendingCount > 1 ? `（${pendingCount}件）` : ""}
                  </span>
                ) : listening ? (
                  <span className="text-sm text-emerald-600">聞いています… 続けて何件でもどうぞ</span>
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
                  className={`relative flex h-20 w-20 items-center justify-center rounded-full text-white shadow-lg transition-colors ${
                    listening ? "bg-red-500" : "bg-emerald-500 active:bg-emerald-600"
                  }`}
                  aria-label={listening ? "聞き取りを止める" : "話して登録"}
                >
                  {listening && <span className="absolute inset-0 animate-ping rounded-full bg-red-400 opacity-40" />}
                  <MicIcon className="relative h-9 w-9" />
                </button>

                {listening && speech.transcript && (
                  <button
                    type="button"
                    onClick={speech.discard}
                    className="absolute right-2 h-12 rounded-full bg-stone-100 px-3 text-xs font-semibold text-stone-600 active:bg-stone-200"
                  >
                    言い直す
                  </button>
                )}
              </div>
              {/* 下の説明文を素早く3回タップすると診断ログを表示（不具合調査用） */}
              <p
                className="mt-1.5 select-none text-[11px] text-stone-400"
                onClick={() => {
                  const now = Date.now();
                  diagTaps.current = [...diagTaps.current.filter((t) => now - t < 1500), now];
                  if (diagTaps.current.length >= 3) {
                    diagTaps.current = [];
                    setShowDiag((v) => !v);
                  }
                }}
              >
                {listening ? "少し黙ると1件ずつ登録・マイクをタップで停止" : "話し終わると自動で登録されます"}
              </p>
              {showDiag && (
                <div className="mt-2 max-h-40 w-full overflow-y-auto rounded-lg bg-stone-900 p-2 font-mono text-[10px] leading-snug text-green-300">
                  <div className="mb-1 text-stone-400">
                    診断ログ（状態: {speech.status}）{" "}
                    {typeof navigator !== "undefined" && navigator.userAgent.match(/OS [\d_]+/)?.[0]}
                  </div>
                  {speech.log.length === 0 ? <div>（まだ記録なし）</div> : speech.log.map((l, i) => <div key={i}>{l}</div>)}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      )}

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

/** 2回タップで削除（誤操作防止。ダイアログを使わないのでホーム画面アプリでも確実に動く） */
function DeleteButton({ onConfirm }: { onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      onClick={() => (armed ? onConfirm() : setArmed(true))}
      className={`mr-2 shrink-0 rounded-xl px-3 py-2.5 text-sm font-semibold ${
        armed ? "bg-red-500 text-white" : "text-stone-400 active:bg-stone-100"
      }`}
      aria-label={armed ? "もう一度タップで削除" : "削除"}
    >
      {armed ? "削除する" : "🗑"}
    </button>
  );
}
