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

interface DeletedToggle {
  shown: boolean;
  toggle: () => void;
}

/**
 * 表示中のファイルが`--git`のbaseからどう変わったかを、本文の頭に一行で示す。
 * ガターの印だけでは「まるごと新しいファイル」か「数行だけ変えたファイル」かが分かりにくいため。
 */
export function ChangeBanner({
  change,
  changeCount,
  deletedToggle,
}: {
  change: FileChange;
  /** 変更が何か所に分かれているか */
  changeCount: number;
  /** 削除された行の表示の切り替え。差し込む行が無ければ渡さない */
  deletedToggle?: DeletedToggle;
}) {
  const Icon = ICONS[change.status];
  return (
    <div
      className={`mdecho-change-banner mb-4 flex flex-wrap items-center gap-x-2 rounded-box border px-3 py-1.5 text-sm ${TONES[change.status]}`}
    >
      <Icon className="size-[1.1em] shrink-0 text-base-content/70" aria-hidden="true" />
      <span className="mdecho-change-summary">{formatChangeSummary(change, changeCount)}</span>
      <span className="ml-auto flex items-center gap-2">
        {deletedToggle && (
          <label className="mdecho-deleted-toggle flex cursor-pointer items-center gap-1">
            <input
              type="checkbox"
              className="checkbox checkbox-xs"
              checked={deletedToggle.shown}
              onChange={deletedToggle.toggle}
              // フォーカスが残ると、j/kやEnterがチェックボックスに取られる
              onMouseDown={(event) => event.preventDefault()}
            />
            削除行を表示
          </label>
        )}
        <LoadedAt />
      </span>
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
  deletedToggle,
}: {
  change: FileChange;
  changedLines: readonly ChangedLineRange[];
  deletedToggle: DeletedToggle | undefined;
}) {
  return (
    <ChangeBanner
      change={change}
      changeCount={useChangedMarks(changedLines).length}
      deletedToggle={deletedToggle}
    />
  );
}
