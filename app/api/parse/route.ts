import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { CATEGORIES, isCategory } from "@/lib/categories";

export const runtime = "nodejs";

const MODEL = process.env.CLAUDE_MODEL || "claude-haiku-5-5";

const SCHEMA = {
  type: "object",
  properties: {
    expenses: {
      type: "array",
      items: {
        type: "object",
        properties: {
          date: { type: "string", description: "YYYY-MM-DD" },
          item: { type: "string", description: "項目名（短く）" },
          amount: { type: "integer", description: "金額（円、税込の数値）" },
          category: { type: "string", enum: [...CATEGORIES] },
        },
        required: ["date", "item", "amount", "category"],
        additionalProperties: false,
      },
    },
  },
  required: ["expenses"],
  additionalProperties: false,
} as const;

function systemPrompt(today: string) {
  return `あなたは家計簿の入力アシスタントです。ユーザーが音声入力した日本語の文章から支出を抽出し、指定のJSONで返します。

今日の日付: ${today}（Asia/Tokyo）

ルール:
- date: 「今日」「さっき」「今朝」や日付の言及がなければ今日。「昨日」「おととい」「先週の金曜」なども今日を基準に YYYY-MM-DD に変換する。
- item: 何に使ったかを簡潔に（例:「スーパー 野菜・鶏肉」「エネオス 軽油」）。店名が分かれば含める。
- amount: 円の整数。「千五百円」「1.5万」なども数値化。音声認識の誤変換（例:「千四百八十円」）も解釈する。
- category: 次から必ず1つ選ぶ → ${CATEGORIES.join(" / ")}
  - スーパーの食材・外食・コンビニ飯・カフェ → 食費
  - 洗剤・ティッシュ・ドラッグストアの日用品 → 日用品
  - ガソリン・軽油・駐車場・高速代・洗車・車検 → 車両・ガソリン費
  - 飲み会・プレゼント・ご祝儀 → 交際費
  - 映画・ゲーム・本・趣味用品・旅行 → 趣味・娯楽
  - 病院・薬・ジム → 医療・健康
  - 家賃・光熱費・通信費・保険・サブスク → 固定費
- 1つの文に別々の支払いが複数あり、それぞれ金額があれば複数要素にする。合計金額しかなければ1件にまとめる。
- 金額が読み取れない場合は expenses を空配列にする。`;
}

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "サーバーに ANTHROPIC_API_KEY が設定されていません" }, { status: 500 });
  }

  let body: { text?: unknown; today?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "不正なリクエストです" }, { status: 400 });
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return NextResponse.json({ error: "テキストが空です" }, { status: 400 });
  if (text.length > 500) return NextResponse.json({ error: "500文字以内で入力してください" }, { status: 400 });

  const today =
    typeof body.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.today)
      ? body.today
      : new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());

  const client = new Anthropic();

  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      system: systemPrompt(today),
      messages: [{ role: "user", content: text }],
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: SCHEMA },
      },
    });

    if (response.stop_reason === "refusal") {
      return NextResponse.json({ error: "解析できませんでした。言い方を変えてお試しください" }, { status: 422 });
    }

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      return NextResponse.json({ error: "解析結果が空でした" }, { status: 502 });
    }

    const parsed = JSON.parse(textBlock.text) as {
      expenses: { date: string; item: string; amount: number; category: string }[];
    };

    const expenses = (parsed.expenses ?? [])
      .filter((e) => Number.isFinite(e.amount) && e.amount > 0)
      .map((e) => ({
        date: /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : today,
        item: String(e.item || "支出").slice(0, 60),
        amount: Math.round(e.amount),
        category: isCategory(e.category) ? e.category : "その他",
      }));

    if (expenses.length === 0) {
      return NextResponse.json({ error: "金額が読み取れませんでした（例:「ランチ 800円」）" }, { status: 422 });
    }

    return NextResponse.json({ expenses });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      return NextResponse.json({ error: "混み合っています。少し待って再送してください" }, { status: 429 });
    }
    if (err instanceof Anthropic.AuthenticationError) {
      return NextResponse.json({ error: "APIキーが無効です（ANTHROPIC_API_KEY を確認）" }, { status: 500 });
    }
    if (err instanceof Anthropic.APIError) {
      console.error("Claude API error", err.status, err.message);
      return NextResponse.json({ error: `AI解析に失敗しました (${err.status ?? "network"})` }, { status: 502 });
    }
    console.error(err);
    return NextResponse.json({ error: "AI解析に失敗しました" }, { status: 500 });
  }
}
