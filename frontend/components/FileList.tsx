import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { formatChangeBadge } from "../lib/change-label.ts";
import {
  buildFileTree,
  collectFiles,
  type FileTreeDir,
  type FileTreeFile,
  type FileTreeNode,
} from "../lib/file-tree.ts";
import type { EntryFile } from "../lib/types.ts";
import { isViewed, loadViewed, saveViewed, toggleViewed } from "../lib/viewed-store.ts";

/** ツリーの1階層ぶんの字下げ。パネルの左端に0.75remの余白を残す */
function indent(depth: number): string {
  return `calc(${depth} * 0.875rem + 0.75rem)`;
}

/**
 * 指定された複数のファイルを切り替える一覧。サイドバーの中に置く。ファイルが1つのときは出さない。
 *
 * 各ファイルに「見た」チェックとコメント数を添えて、どこまで読んだかを追えるようにする。
 * チェックはファイルの内容が変わると外れる(AIが直したファイルだけ読み直せばよいように)。
 */
export function FileList({
  entries,
  relPath,
  commentCounts,
}: {
  entries: EntryFile[];
  relPath: string;
  /** ファイルごとのコメント数(relPathで引く) */
  commentCounts: ReadonlyMap<string, number>;
}) {
  const [viewed, setViewed] = useState(loadViewed);
  const tree = useMemo(() => buildFileTree(entries), [entries]);
  // 既定ではすべて開いておき、閉じたディレクトリだけを覚える
  const [closedDirs, setClosedDirs] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => saveViewed(viewed), [viewed]);

  if (entries.length < 2) return null;

  const viewedCount = entries.filter((entry) => isViewed(viewed, entry.relPath, entry.hash)).length;

  function renderFile(file: FileTreeFile, depth: number) {
    const { entry } = file;
    const isCurrent = entry.relPath === relPath;
    const entryViewed = isViewed(viewed, entry.relPath, entry.hash);
    const commentCount = commentCounts.get(entry.relPath) ?? 0;
    const { change } = entry;
    const changeBadge = change && formatChangeBadge(change);
    return (
      <div
        key={entry.url}
        className={`mdecho-file-list-item flex items-center gap-2 py-1 pr-3 text-[13px] ${
          isCurrent ? "bg-(--mdecho-selection)" : "hover:bg-base-300/50"
        }`}
        style={{ paddingLeft: indent(depth) }}
      >
        <input
          type="checkbox"
          className="checkbox checkbox-xs shrink-0"
          aria-label={`${entry.filePath} を確認済みにする`}
          title={entryViewed ? "確認済み" : "確認済みにする"}
          checked={entryViewed}
          disabled={entry.hash === ""}
          onChange={() => setViewed((current) => toggleViewed(current, entry.relPath, entry.hash))}
        />
        {/* ファイルごとに別のページなので、普通のリンクで移動する。
            コメントはファイルごとに保存しているため、行き来しても消えない。 */}
        <a
          href={entry.url}
          aria-current={isCurrent ? "page" : undefined}
          title={entry.filePath}
          className={`min-w-0 flex-1 truncate transition-colors ${
            isCurrent
              ? "font-semibold text-base-content"
              : entryViewed
                ? "text-base-content/55 hover:text-base-content"
                : "text-base-content/80 hover:text-base-content"
          }`}
        >
          {file.name}
        </a>
        {change && changeBadge && (
          <span
            className={`mdecho-file-list-change shrink-0 font-mono text-xs ${
              change.status === "added" ? "text-success" : "text-warning"
            }`}
            title={
              change.status === "added"
                ? `新規ファイル(${change.added}行)`
                : `${change.added}行追加、${change.deleted}行削除`
            }
          >
            {changeBadge}
          </span>
        )}
        {commentCount > 0 && (
          <span
            className="mdecho-file-list-comment-count shrink-0 bg-accent px-1.5 text-xs font-bold text-accent-content tabular-nums"
            title={`コメント${commentCount}件`}
          >
            {commentCount}
          </span>
        )}
      </div>
    );
  }

  function renderDir(dir: FileTreeDir, depth: number) {
    const isOpen = !closedDirs.has(dir.key);
    const files = collectFiles(dir.children);
    const allViewed = files.every((entry) => isViewed(viewed, entry.relPath, entry.hash));
    const Chevron = isOpen ? ChevronDown : ChevronRight;
    return (
      <div key={`dir:${dir.key}`} className="mdecho-file-list-dir">
        <button
          type="button"
          className={`flex w-full items-center gap-1 py-1 pr-3 text-left text-[13px] transition-colors hover:text-base-content ${
            allViewed ? "text-base-content/55" : "text-base-content/75"
          }`}
          style={{ paddingLeft: indent(depth) }}
          aria-expanded={isOpen}
          title={dir.key}
          onClick={() =>
            setClosedDirs((current) => {
              const next = new Set(current);
              if (isOpen) next.add(dir.key);
              else next.delete(dir.key);
              return next;
            })
          }
        >
          <Chevron className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{dir.name}</span>
          {!isOpen && (
            <span className="shrink-0 text-xs tabular-nums text-base-content/75">
              {files.filter((entry) => isViewed(viewed, entry.relPath, entry.hash)).length}/
              {files.length}
            </span>
          )}
        </button>
        {isOpen && <div role="group">{renderNodes(dir.children, depth + 1)}</div>}
      </div>
    );
  }

  function renderNodes(nodes: readonly FileTreeNode[], depth: number) {
    return nodes.map((node) =>
      node.kind === "dir" ? renderDir(node, depth) : renderFile(node, depth),
    );
  }

  return (
    <nav
      className="mdecho-file-list max-h-1/2 flex-none overflow-y-auto border-b border-base-300 py-3"
      aria-label="ファイル一覧"
    >
      <p className="mdecho-file-list-progress mb-1 px-3 text-xs text-base-content/75">
        確認済み {viewedCount} / {entries.length}
      </p>
      {renderNodes(tree, 0)}
    </nav>
  );
}
