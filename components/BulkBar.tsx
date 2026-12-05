"use client";

import { useEffect, useState } from "react";
import { CATEGORIES, CATEGORY_STYLE, type Category } from "@/lib/categories";
import { todayLocal } from "@/lib/storage";

type Props = {
  count: number;
  allSelected: boolean;
  allLabel: string;
  onToggleAll: () => void;
  onCategory: (c: Category) => void;
  onDate: (date: string) => void;
  onDelete: () => void;
  onDone: () => void;
};

/** 複数選択中に画面下に出る操作バー（カテゴリ変更・日付変更・削除） */
export default function BulkBar({ count, allSelected, allLabel, onToggleAll, onCategory, onDate, onDelete, onDone }: Props) {
  const [sheet, setSheet] = useState<"category" | "date" | null>(null);
  const [armDelete, setArmDelete] = useState(false);
  const [date, setDate] = useState(todayLocal());

  useEffect(() => {
    if (!armDelete) return;
    const t = setTimeout(() => setArmDelete(false), 3000);
    return () => clearTimeout(t);
  }, [armDelete]);

  useEffect(() => setArmDelete(false), [count]);

  const disabled = count === 0;

  return (
    <>
      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
        <div className="mx-auto max-w-md px-4 pt-3">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-bold">
              {count > 0 ? `${count}件を選択中` : "編集する支出をタップして選択"}
            </span>
            <div className="flex gap-2">
              <button
                onClick={onToggleAll}
                className="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-600 active:bg-stone-200"
              >
                {allSelected ? "全解除" : allLabel}
              </button>
              <button
                onClick={onDone}
                className="rounded-full bg-stone-800 px-4 py-1.5 text-xs font-bold text-white active:bg-stone-900"
              >
                完了
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              disabled={disabled}
              onClick={() => setSheet("category")}
              className="rounded-2xl bg-stone-100 py-3.5 text-sm font-bold text-stone-700 active:bg-stone-200 disabled:opacity-40"
            >
              🏷 カテゴリ
            </button>
            <button
              disabled={disabled}
              onClick={() => setSheet("date")}
              className="rounded-2xl bg-stone-100 py-3.5 text-sm font-bold text-stone-700 active:bg-stone-200 disabled:opacity-40"
            >
              📅 日付
            </button>
            <button
              disabled={disabled}
              onClick={() => (armDelete ? onDelete() : setArmDelete(true))}
              className={`rounded-2xl py-3.5 text-sm font-bold disabled:opacity-40 ${
                armDelete ? "bg-red-500 text-white" : "bg-red-50 text-red-600 active:bg-red-100"
              }`}
            >
              {armDelete ? `${count}件 削除する` : "🗑 削除"}
            </button>
          </div>
        </div>
      </div>

      {sheet && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={() => setSheet(null)}>
          <div
            className="pb-safe w-full rounded-t-3xl bg-white px-5 pt-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-stone-300" />
            {sheet === "category" ? (
              <>
                <h2 className="mb-4 text-lg font-bold">{count}件のカテゴリを変更</h2>
                <div className="mb-4 grid grid-cols-2 gap-2">
                  {CATEGORIES.map((c) => (
                    <button
                      key={c}
                      onClick={() => {
                        onCategory(c);
                        setSheet(null);
                      }}
                      className="flex items-center gap-2 rounded-xl border border-stone-200 px-3 py-3 text-left text-sm active:bg-stone-100"
                    >
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: CATEGORY_STYLE[c].color }} />
                      {c}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <h2 className="mb-4 text-lg font-bold">{count}件の日付を変更</h2>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="mb-4 w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none focus:border-emerald-500"
                />
                <button
                  disabled={!/^\d{4}-\d{2}-\d{2}$/.test(date)}
                  onClick={() => {
                    onDate(date);
                    setSheet(null);
                  }}
                  className="mb-4 w-full rounded-2xl bg-emerald-500 py-4 font-bold text-white active:bg-emerald-600 disabled:opacity-50"
                >
                  この日付にする
                </button>
              </>
            )}
            <button
              onClick={() => setSheet(null)}
              className="mb-2 w-full rounded-2xl bg-stone-100 py-3.5 font-bold text-stone-600 active:bg-stone-200"
            >
              キャンセル
            </button>
          </div>
        </div>
      )}
    </>
  );
}
