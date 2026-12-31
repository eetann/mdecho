import { FileCheck, FileDiff, FilePlus } from "lucide-react";
import { LoadedAt } from "./LoadedAt.tsx";
import { formatChangeSummary } from "../lib/change-label.ts";
import { useChangedMarks } from "../hooks/useChangeNavigation.ts";
import type { ChangedLineRange, FileChange } from "../lib/types.ts";

const ICONS = { added: FilePlus, modified: FileDiff, unchanged: FileCheck } as const;

const TONES = {
  added: "border-success/40 bg-success/10",
  modified: "border-warning/40 bg-warning/10",
  unchanged: "border-base-300 bg-base-200",
} as const;

/**
 * 表示中のファイルが`--git`のbaseからどう変わったかを、本文の頭に一行で示す。
 * ガターの印だけでは「まるごと新しいファイル」か「数行だけ変えたファイル」かが分かりにくいため。
 */
export function ChangeBanner({
  change,
  changeCount,
}: {
  change: FileChange;
  /** 変更が何か所に分かれているか */
  changeCount: number;
}) {
  const Icon = ICONS[change.status];
  return (
    <div
      className={`mdecho-change-banner mb-4 flex flex-wrap items-center gap-x-2 rounded-box border px-3 py-1.5 text-sm ${TONES[change.status]}`}
    >
      <Icon className="size-[1.1em] shrink-0 text-base-content/70" aria-hidden="true" />
      <span className="mdecho-change-summary">{formatChangeSummary(change, changeCount)}</span>
      <LoadedAt className="ml-auto" />
    </div>
  );
}

/**
 * Markdownの画面のバナー。か所数を、ガターの印や前後の変更へ飛ぶボタンと同じ単位で数える。
 * 本文のカーソル(useCursorLine)を使うので、Markdownの画面でだけ描画すること。
 */
export function MarkdownChangeBanner({
  change,
  changedLines,
}: {
  change: FileChange;
  changedLines: readonly ChangedLineRange[];
}) {
  return <ChangeBanner change={change} changeCount={useChangedMarks(changedLines).length} />;
}
