# 声で家計簿（Next.js + Claude API）

iPhone の音声入力で「さっきスーパーで野菜と鶏肉買って1480円」と話すだけで、
Claude が日付・項目・金額・カテゴリに変換して記録する家計簿 PWA。

## 構成

| パス | 役割 |
|---|---|
| `app/api/parse/route.ts` | テキスト → Claude API（構造化出力）→ 支出JSON |
| `app/api/auth/route.ts` | パスコード照合、認証Cookie（1年）発行 |
| `middleware.ts` | 未認証なら `/login` へリダイレクト（APIは401） |
| `components/KakeiboApp.tsx` | ダッシュボード・下部入力欄・CSV出力 |
| `components/EditSheet.tsx` | 金額/カテゴリ/日付の修正・削除シート |
| `lib/csv.ts` | CSV生成（Shift-JIS / UTF-8 BOM付き） |
| `app/manifest.ts`, `app/pwa-icon/` | ホーム画面追加用マニフェストとアイコン |

データは端末の LocalStorage（`kakeibo.expenses.v1`）に保存されます。
Safari のタブと「ホーム画面に追加」したアプリは保存領域が別なので、普段はホーム画面アプリ側で使ってください。

## ローカル開発

```bash
cp .env.example .env.local   # 値を書き換える
npm install
npm run dev
```

## 環境変数

| 名前 | 必須 | 内容 |
|---|---|---|
| `ANTHROPIC_API_KEY` | ✅ | Claude API キー |
| `APP_PASSWORD` | ✅ | ロック画面のパスコード（変更すると全端末が再ロック） |
| `CLAUDE_MODEL` | 任意 | 既定 `claude-haiku-5-5` |
