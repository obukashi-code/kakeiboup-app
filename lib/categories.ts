export const CATEGORIES = [
  "食費",
  "日用品",
  "車両・ガソリン費",
  "交際費",
  "趣味・娯楽",
  "医療・健康",
  "固定費",
  "その他",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_STYLE: Record<Category, { bar: string; chip: string; emoji: string }> = {
  食費: { bar: "bg-orange-400", chip: "bg-orange-100 text-orange-700", emoji: "🍙" },
  日用品: { bar: "bg-sky-400", chip: "bg-sky-100 text-sky-700", emoji: "🧻" },
  "車両・ガソリン費": { bar: "bg-slate-500", chip: "bg-slate-200 text-slate-700", emoji: "⛽" },
  交際費: { bar: "bg-pink-400", chip: "bg-pink-100 text-pink-700", emoji: "🍻" },
  "趣味・娯楽": { bar: "bg-violet-400", chip: "bg-violet-100 text-violet-700", emoji: "🎮" },
  "医療・健康": { bar: "bg-emerald-400", chip: "bg-emerald-100 text-emerald-700", emoji: "💊" },
  固定費: { bar: "bg-amber-500", chip: "bg-amber-100 text-amber-800", emoji: "🏠" },
  その他: { bar: "bg-gray-400", chip: "bg-gray-100 text-gray-700", emoji: "📦" },
};

export function isCategory(v: unknown): v is Category {
  return typeof v === "string" && (CATEGORIES as readonly string[]).includes(v);
}
