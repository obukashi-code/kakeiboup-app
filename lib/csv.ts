import Encoding from "encoding-japanese";
import type { Expense } from "./storage";

export type CsvEncoding = "sjis" | "utf8";

function esc(v: string | number): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsvText(list: Expense[]): string {
  const header = ["日付", "項目", "金額", "カテゴリ", "メモ"];
  const rows = [...list]
    .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1))
    .map((e) => [e.date, e.item, e.amount, e.category, e.memo ?? ""].map(esc).join(","));
  return [header.join(","), ...rows].join("\r\n") + "\r\n";
}

export function toCsvBlob(list: Expense[], encoding: CsvEncoding): Blob {
  const text = toCsvText(list);
  if (encoding === "utf8") {
    // BOM付きにして Excel でも文字化けしないように
    return new Blob(["﻿", text], { type: "text/csv;charset=utf-8" });
  }
  const sjis = Encoding.convert(Encoding.stringToCode(text), { to: "SJIS", from: "UNICODE" });
  return new Blob([new Uint8Array(sjis)], { type: "text/csv;charset=shift_jis" });
}

/** iPhone(特にホーム画面アプリ)では共有シート経由が確実。その他は通常ダウンロード */
export async function downloadCsv(list: Expense[], encoding: CsvEncoding, filename: string) {
  const blob = toCsvBlob(list, encoding);
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (isIOS && typeof navigator.canShare === "function") {
    const file = new File([blob], filename, { type: "text/csv" });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        // 共有失敗時は通常ダウンロードへフォールバック
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
