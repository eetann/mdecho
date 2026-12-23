import { Check, Copy, Menu } from "lucide-react";
import { useState } from "react";
import type { ClipboardFormat } from "../../src/config/defaults.ts";
import { buildClipboardText, type CommentGroup } from "../lib/clipboard-text.ts";
import type { ChangedLineRange, FileChange } from "../lib/types.ts";
import { ChangeNavigator } from "./ChangeNavigator.tsx";

const COPIED_LABEL_DURATION_MS = 1500;

type CopyState = "idle" | "copied" | "failed";

/**
 * 画面の上端に貼り付くバー。レビュー中に何度も押すもの(変更箇所の移動とコメントのコピー)だけを
 * 右側に集める。それ以外の操作は左のSidebarにある。
 */
export function Toolbar({
  relPath,
  filePath,
  commentGroups,
  clipboardFormat,
  otherFileCount,
  changedLines,
  change,
  toggleSidebar,
  fullWidth = false,
}: {
  /** Markdownのあるディレクトリを起点にした、表示中ファイルの相対パス */
  relPath: string;
  /** `-f`に渡したパスと同じ書き方で表した、表示中ファイルのパス(クリップボードに載る) */
  filePath: string;
  /** 表示中のファイルと、リンク先で書いたコメントを合わせたコピー対象 */
  commentGroups: CommentGroup[];
  clipboardFormat: ClipboardFormat;
  /** コピー対象のうち、表示中ではないファイルのコメント数 */
  otherFileCount: number;
  changedLines: ChangedLineRange[];
  change: FileChange | undefined;
  toggleSidebar: () => void;
  /** 本文の列に揃えず、画面の幅いっぱいに並べる(HTMLの画面) */
  fullWidth?: boolean;
}) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const [pathCopyState, setPathCopyState] = useState<CopyState>("idle");
  // まるごと新しいファイルは変更が1つの塊なので、行き来する先が無い
  const canNavigateChanges = change?.status === "modified" && changedLines.length > 0;

  const totalCount = commentGroups.reduce(
    (total, group) => total + Array.from(group.comments).length,
    0,
  );
  const copyLabel =
    copyState === "copied"
      ? "Copied!"
      : copyState === "failed"
        ? "Copy failed"
        : totalCount === 0
          ? "Copy"
          : `Copy (${totalCount})`;
  // 画面に見えている数と違うことがあるため、内訳を添えておく。
  const otherFilesNote =
    otherFileCount === 0 ? undefined : `他のファイルの${otherFileCount}件を含む`;

  async function handleCopyClick() {
    if (totalCount === 0) return;
    try {
      await navigator.clipboard.writeText(buildClipboardText(commentGroups, clipboardFormat));
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    setTimeout(() => setCopyState("idle"), COPIED_LABEL_DURATION_MS);
  }

  // AIエージェントへ「このファイル」と伝えるときに貼れるよう、コメントのコピーと同じ書き方のパスを載せる
  async function handlePathCopyClick() {
    try {
      await navigator.clipboard.writeText(filePath);
      setPathCopyState("copied");
    } catch {
      setPathCopyState("failed");
    }
    setTimeout(() => setPathCopyState("idle"), COPIED_LABEL_DURATION_MS);
  }
  const PathCopyIcon = pathCopyState === "copied" ? Check : Copy;
  const pathCopyTitle =
    pathCopyState === "copied"
      ? "コピーしました"
      : pathCopyState === "failed"
        ? "コピーに失敗しました"
        : `${filePath} をコピー`;

  return (
    <header className="mdecho-toolbar sticky top-0 z-20 border-b border-base-300 bg-base-100">
      {/* 本文の列と左右を揃えて、広い画面でも右の操作が本文から離れないようにする */}
      <div
        className={`mx-auto flex h-12 w-full items-center gap-2 px-8 max-md:px-3 ${
          fullWidth ? "" : "max-w-[var(--mdecho-content-width)]"
        }`}
      >
        {/* アイコンの列も隠れる幅でだけ要る */}
        <button
          type="button"
          className="mdecho-sidebar-toggle btn btn-sm btn-square btn-ghost sm:hidden"
          aria-label="サイドバーを開く"
          title="メニュー"
          onClick={toggleSidebar}
        >
          <Menu className="size-[1.1em]" />
        </button>
        {/* ボタンはパスの直後に置きたいので、伸びる役は外側のdivに持たせる */}
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <span
            className="mdecho-file-path min-w-0 truncate text-sm font-semibold"
            title={filePath}
          >
            {relPath}
          </span>
          <button
            type="button"
            id="mdecho-copy-path-button"
            className={`btn btn-xs btn-square btn-ghost shrink-0 ${pathCopyState === "failed" ? "text-error" : "text-base-content/70"}`}
            aria-label="copy file path"
            title={pathCopyTitle}
            onClick={handlePathCopyClick}
          >
            <PathCopyIcon className="size-[1.1em]" />
          </button>
        </div>
        {canNavigateChanges && <ChangeNavigator changedLines={changedLines} />}
        <button
          type="button"
          id="mdecho-copy-button"
          className="btn btn-sm btn-primary min-w-28 font-bold max-md:min-w-0"
          disabled={totalCount === 0}
          title={otherFilesNote}
          onClick={handleCopyClick}
        >
          {copyLabel}
        </button>
      </div>
    </header>
  );
}
