/** 日付と時刻をブラウザのタイムゾーンで`2026/01/02 03:04:05`の形にする */
export function formatLoadedAt(date: Date): string {
  return date.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
