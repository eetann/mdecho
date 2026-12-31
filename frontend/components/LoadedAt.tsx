import { formatLoadedAt } from "../lib/loaded-at.ts";

// ライブリロードはページごと読み直すので、このモジュールを読んだ時刻が今の内容を読み込んだ時刻になる
const loadedAt = new Date();

/** 今見ている内容がいつ読み込まれたものか */
export function LoadedAt({ className = "" }: { className?: string }) {
  return (
    <div className={`mdecho-loaded-at text-xs whitespace-nowrap text-base-content/60 ${className}`}>
      読み込み: <time dateTime={loadedAt.toISOString()}>{formatLoadedAt(loadedAt)}</time>
    </div>
  );
}
