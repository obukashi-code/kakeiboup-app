"use client";

import { useMemo, useState } from "react";
import { CATEGORIES, CATEGORY_STYLE, type Category } from "@/lib/categories";
import type { Expense } from "@/lib/storage";

const yen = (n: number) => `¥${n.toLocaleString("ja-JP")}`;
const ACCENT = "#257de0";
const MUTED = "#d6d3d1";

/** 目盛りをキリのいい数字に丸める */
function niceMax(v: number) {
  if (v <= 0) return 1000;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}
const shortYen = (n: number) => (n >= 10000 ? `${(n / 10000).toLocaleString("ja-JP")}万` : n.toLocaleString("ja-JP"));

/* ───────────── カテゴリ別：100%帯 + 一覧バー ───────────── */

export function CategoryBreakdown({ list }: { list: Expense[] }) {
  const { rows, total } = useMemo(() => {
    const map = new Map<Category, number>();
    for (const e of list) map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    const rows = CATEGORIES.map((c) => ({ c, v: map.get(c) ?? 0 }))
      .filter((r) => r.v > 0)
      .sort((a, b) => b.v - a.v);
    return { rows, total: rows.reduce((s, r) => s + r.v, 0) };
  }, [list]);

  if (rows.length === 0) return null;
  const max = rows[0].v;

  return (
    <div>
      {/* 全体の内訳をひと目で：1本の帯 */}
      <div className="mb-4 flex h-5 w-full gap-[2px] overflow-hidden rounded-md" role="img" aria-label="カテゴリ別の割合">
        {rows.map(({ c, v }) => (
          <div
            key={c}
            title={`${c} ${yen(v)}`}
            style={{ width: `${(v / total) * 100}%`, background: CATEGORY_STYLE[c].color }}
            className="h-full min-w-[3px]"
          />
        ))}
      </div>

      {/* 内訳リスト（金額順） */}
      <ul className="space-y-2.5">
        {rows.map(({ c, v }) => (
          <li key={c} className="grid grid-cols-[8.5rem_1fr_auto] items-center gap-2 text-sm">
            <span className="flex items-center gap-1.5 truncate">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: CATEGORY_STYLE[c].color }} />
              <span className="truncate">{c}</span>
            </span>
            <span className="h-2 overflow-hidden rounded-full bg-stone-100">
              <span
                className="block h-full rounded-full"
                style={{ width: `${(v / max) * 100}%`, background: CATEGORY_STYLE[c].color }}
              />
            </span>
            <span className="text-right tabular-nums">
              <span className="font-semibold">{yen(v)}</span>
              <span className="ml-1 text-xs text-stone-400">{Math.round((v / total) * 100)}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ───────────── 日別の棒グラフ ───────────── */

export function DailyChart({ list, month, today }: { list: Expense[]; month: string; today: string }) {
  const [sel, setSel] = useState<number | null>(null);
  const [y, m] = month.split("-").map(Number);
  const days = new Date(y, m, 0).getDate();

  const values = useMemo(() => {
    const arr = Array(days).fill(0) as number[];
    for (const e of list) {
      const d = Number(e.date.slice(8, 10));
      if (d >= 1 && d <= days) arr[d - 1] += e.amount;
    }
    return arr;
  }, [list, days]);

  const top = niceMax(Math.max(...values));
  const isCurrent = today.startsWith(month);
  const todayNum = isCurrent ? Number(today.slice(8, 10)) : null;
  const shown = sel ?? (todayNum && values[todayNum - 1] > 0 ? todayNum : null);
  const H = 120;

  return (
    <div>
      <div className="mb-2 h-5 text-sm">
        {shown ? (
          <span>
            <span className="text-stone-500">
              {m}/{shown}
              {shown === todayNum ? "（今日）" : ""}
            </span>{" "}
            <span className="font-bold tabular-nums">{yen(values[shown - 1])}</span>
          </span>
        ) : (
          <span className="text-stone-400">棒をタップすると金額が出ます</span>
        )}
      </div>
      <div className="relative" style={{ height: H }}>
        {/* 目盛り線 */}
        {[1, 0.5].map((r) => (
          <div key={r} className="absolute inset-x-0 border-t border-dashed border-stone-200" style={{ top: H * (1 - r) }}>
            <span className="absolute -top-2 right-0 bg-white pl-1 text-[10px] text-stone-400">{shortYen(top * r)}</span>
          </div>
        ))}
        <div className="absolute inset-x-0 bottom-0 border-t border-stone-300" />
        <div className="absolute inset-0 flex items-end gap-[2px] pr-8">
          {values.map((v, i) => {
            const d = i + 1;
            const active = shown === d;
            return (
              <button
                key={d}
                type="button"
                onClick={() => setSel(active && sel ? null : d)}
                onPointerEnter={(e) => e.pointerType === "mouse" && setSel(d)}
                className="flex h-full flex-1 items-end"
                aria-label={`${m}月${d}日 ${yen(v)}`}
              >
                <span
                  className="block w-full rounded-t-[3px]"
                  style={{
                    height: v ? Math.max((v / top) * H, 3) : 0,
                    background: active ? "#1b5fb0" : todayNum && d > todayNum ? MUTED : ACCENT,
                  }}
                />
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-1 flex justify-between pr-8 text-[10px] text-stone-400">
        <span>1日</span>
        <span>10日</span>
        <span>20日</span>
        <span>{days}日</span>
      </div>
    </div>
  );
}

/* ───────────── 月ごとの推移（直近6か月） ───────────── */

export function MonthlyTrend({ all, month }: { all: Expense[]; month: string }) {
  const [sel, setSel] = useState<string | null>(null);
  const months = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(y, m - 6 + i, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    });
  }, [month]);

  const totals = useMemo(() => {
    const map = new Map<string, number>(months.map((k) => [k, 0]));
    for (const e of all) {
      const k = e.date.slice(0, 7);
      if (map.has(k)) map.set(k, map.get(k)! + e.amount);
    }
    return months.map((k) => ({ k, v: map.get(k)! }));
  }, [all, months]);

  const top = niceMax(Math.max(...totals.map((t) => t.v)));
  const H = 110;
  const shown = sel ?? month;
  const shownVal = totals.find((t) => t.k === shown)?.v ?? 0;

  return (
    <div>
      <div className="mb-2 h-5 text-sm">
        <span className="text-stone-500">
          {Number(shown.slice(5))}月{shown === month ? "（表示中）" : ""}
        </span>{" "}
        <span className="font-bold tabular-nums">{yen(shownVal)}</span>
      </div>
      <div className="relative" style={{ height: H }}>
        <div className="absolute inset-x-0 bottom-0 border-t border-stone-300" />
        <div className="absolute inset-0 flex items-end gap-3 px-1">
          {totals.map(({ k, v }) => {
            const isMonth = k === month;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setSel(sel === k ? null : k)}
                onPointerEnter={(e) => e.pointerType === "mouse" && setSel(k)}
                className="flex h-full flex-1 items-end"
                aria-label={`${Number(k.slice(5))}月 ${yen(v)}`}
              >
                <span
                  className="block w-full rounded-t"
                  style={{
                    height: v ? Math.max((v / top) * H, 3) : 0,
                    background: isMonth ? ACCENT : sel === k ? "#a8a29e" : MUTED,
                  }}
                />
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-1 flex gap-3 px-1 text-center text-[11px] text-stone-500">
        {totals.map(({ k }) => (
          <span key={k} className={`flex-1 ${k === month ? "font-bold text-stone-800" : ""}`}>
            {Number(k.slice(5))}月
          </span>
        ))}
      </div>
    </div>
  );
}
