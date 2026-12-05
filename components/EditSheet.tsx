"use client";

import { useEffect, useState } from "react";
import { CATEGORIES, CATEGORY_STYLE, type Category } from "@/lib/categories";
import type { Expense } from "@/lib/storage";

type Props = {
  expense: Expense;
  onSave: (e: Expense) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
};

export default function EditSheet({ expense, onSave, onDelete, onClose }: Props) {
  const [date, setDate] = useState(expense.date);
  const [item, setItem] = useState(expense.item);
  const [amount, setAmount] = useState(String(expense.amount));
  const [category, setCategory] = useState<Category>(expense.category);
  const [armDelete, setArmDelete] = useState(false);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const amountNum = Number(amount.replace(/[^\d]/g, ""));
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && amountNum > 0;

  function save() {
    if (!valid) return;
    onSave({ ...expense, date, item: item.trim() || "支出", amount: amountNum, category });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={onClose}>
      <div
        className="pb-safe max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white px-5 pt-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-stone-300" />
        <h2 className="mb-4 text-lg font-bold">支出を編集</h2>

        <label className="mb-1 block text-xs font-semibold text-stone-500">金額</label>
        <div className="mb-4 flex items-center rounded-2xl border border-stone-300 px-4 focus-within:border-emerald-500">
          <span className="mr-1 text-xl text-stone-400">¥</span>
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
            className="w-full bg-transparent py-3 text-2xl font-bold outline-none"
          />
        </div>

        <label className="mb-1 block text-xs font-semibold text-stone-500">カテゴリ</label>
        <div className="mb-4 grid grid-cols-2 gap-2">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`rounded-xl border px-3 py-2.5 text-left text-sm ${
                category === c
                  ? "border-emerald-500 bg-emerald-50 font-bold text-emerald-700"
                  : "border-stone-200 text-stone-700"
              }`}
            >
              {CATEGORY_STYLE[c].emoji} {c}
            </button>
          ))}
        </div>

        <label className="mb-1 block text-xs font-semibold text-stone-500">項目名</label>
        <input
          value={item}
          onChange={(e) => setItem(e.target.value)}
          className="mb-4 w-full rounded-2xl border border-stone-300 px-4 py-3 outline-none focus:border-emerald-500"
        />

        <label className="mb-1 block text-xs font-semibold text-stone-500">日付</label>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="mb-4 w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none focus:border-emerald-500"
        />

        {expense.memo && (
          <p className="mb-4 rounded-xl bg-stone-100 px-3 py-2 text-xs text-stone-500">
            🎤 「{expense.memo}」
          </p>
        )}

        <div className="flex gap-3 pb-2">
          <button
            type="button"
            onClick={() => (armDelete ? onDelete(expense.id) : setArmDelete(true))}
            className={`rounded-2xl px-4 py-4 font-bold ${
              armDelete ? "bg-red-500 text-white" : "border border-red-200 text-red-600 active:bg-red-50"
            }`}
          >
            {armDelete ? "本当に削除" : "削除"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-2xl bg-stone-100 py-4 font-bold text-stone-600 active:bg-stone-200"
          >
            閉じる
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!valid}
            className="flex-1 rounded-2xl bg-emerald-500 py-4 font-bold text-white active:bg-emerald-600 disabled:opacity-50"
          >
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
