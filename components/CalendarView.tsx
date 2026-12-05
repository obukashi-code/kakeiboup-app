"use client";

import { useMemo } from "react";
import type { Expense } from "@/lib/storage";

const shortYen = (n: number) =>
  n >= 10000 ? `${(Math.round(n / 1000) / 10).toLocaleString("ja-JP")}万` : n.toLocaleString("ja-JP");

type Props = {
  list: Expense[]; // 表示中の月の支出
  month: string; // YYYY-MM
  today: string; // YYYY-MM-DD
  selectedDay: string | null;
  onSelect: (day: string | null) => void;
};

/** 月のカレンダー。日ごとの合計を色の濃さで表示し、タップでその日を選択 */
export default function CalendarView({ list, month, today, selectedDay, onSelect }: Props) {
  const [y, m] = month.split("-").map(Number);
  const days = new Date(y, m, 0).getDate();
  const firstWeekday = new Date(y, m - 1, 1).getDay();

  const { totals, counts, max } = useMemo(() => {
    const totals = Array(days + 1).fill(0) as number[];
    const counts = Array(days + 1).fill(0) as number[];
    for (const e of list) {
      const d = Number(e.date.slice(8, 10));
      if (d >= 1 && d <= days) {
        totals[d] += e.amount;
        counts[d] += 1;
      }
    }
    return { totals, counts, max: Math.max(...totals) };
  }, [list, days]);

  const cells: (number | null)[] = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: days }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);

  return (
    <div>
      <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-semibold">
        {"日月火水木金土".split("").map((w, i) => (
          <span key={w} className={i === 0 ? "text-red-500" : i === 6 ? "text-sky-600" : "text-stone-400"}>
            {w}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (d === null) return <span key={`x${i}`} />;
          const key = `${month}-${String(d).padStart(2, "0")}`;
          const v = totals[d];
          // 金額が大きいほど濃い青（1色の濃淡）
          const alpha = v && max ? 0.12 + 0.68 * (v / max) : 0;
          const dark = alpha > 0.5;
          const isToday = key === today;
          const isSel = key === selectedDay;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelect(isSel ? null : key)}
              aria-pressed={isSel}
              aria-label={`${m}月${d}日 ${v ? `${v.toLocaleString("ja-JP")}円 ${counts[d]}件` : "支出なし"}`}
              className={`flex h-12 flex-col items-center justify-center rounded-lg text-xs leading-tight transition ${
                isSel ? "ring-2 ring-emerald-500 ring-offset-1" : isToday ? "ring-1 ring-stone-400" : ""
              }`}
              style={{ background: alpha ? `rgba(37,125,224,${alpha.toFixed(2)})` : "#fafaf9" }}
            >
              <span className={`font-semibold ${dark ? "text-white" : "text-stone-700"}`}>{d}</span>
              <span className={`text-[10px] tabular-nums ${dark ? "text-white/90" : "text-stone-500"}`}>
                {v ? shortYen(v) : ""}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
