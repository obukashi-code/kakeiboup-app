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

// グラフ用の色：カテゴリの並び順に固定で割り当て（色覚多様性チェック済みのパレット）
export const CATEGORY_STYLE: Record<Category, { color: string; emoji: string }> = {
  食費: { color: "#257de0", emoji: "🍙" },
  日用品: { color: "#f47230", emoji: "🧻" },
  "車両・ガソリン費": { color: "#00b894", emoji: "⛽" },
  交際費: { color: "#f2a600", emoji: "🍻" },
  "趣味・娯楽": { color: "#ee7fac", emoji: "🎮" },
  "医療・健康": { color: "#008a17", emoji: "💊" },
  固定費: { color: "#6a4ce2", emoji: "🏠" },
  その他: { color: "#ec4647", emoji: "📦" },
};

export function isCategory(v: unknown): v is Category {
  return typeof v === "string" && (CATEGORIES as readonly string[]).includes(v);
}
