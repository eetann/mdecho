import { type WheelEvent, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from "react";
import type { PendingQuote } from "../hooks/useComments.ts";
import type { HtmlTarget } from "../hooks/useHtmlFrame.ts";
import { parseKey } from "../lib/comment-keys.ts";
import { findAnchorIndex, stackTops } from "../lib/html-targets.ts";
import type { Comment } from "../lib/types.ts";
import { CommentSlot } from "./CommentSlot.tsx";

const GAP_PX = 8;

/**
 * HTMLの右に置く、コメントの列。各コメントを対象要素の高さに揃えて並べ、
 * 重なるものは下へずらす(Google Docsの余白のコメントと同じ)。
 *
 * iframeの中は独立してスクロールするので、この列もiframeのスクロールに合わせて動かす。
 * 列そのものはoverflow: clipにしてある。hiddenだとエディタにフォーカスしたときブラウザが
 * 列を勝手にスクロールさせ、iframeとの位置がずれる。
 */
export function HtmlCommentColumn({
  frameWindow,
  targets,
  layoutVersion,
  comments,
  editing,
  pendingQuote,
  activeKey,
  readMode,
  openEditor,
  activateEditor,
  cancelEditing,
  save,
  deleteComment,
  focusLine,
}: {
  frameWindow: Window | null;
  targets: readonly HtmlTarget[];
  layoutVersion: number;
  comments: Map<string, Comment>;
  editing: Map<string, string>;
  pendingQuote: PendingQuote | null;
  activeKey: string | null;
  readMode: boolean;
  openEditor: (startLine: number, endLine: number) => void;
  activateEditor: (key: string) => void;
  cancelEditing: (key: string) => void;
  save: (key: string, text: string) => void;
  deleteComment: (key: string) => void;
  /** コメントを押したとき、その行の要素へカーソルを移す */
  focusLine: (line: number) => void;
}) {
  const innerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef(new Map<string, HTMLDivElement>());
  const [heightVersion, bumpHeight] = useReducer((v: number) => v + 1, 0);

  const keys = useMemo(() => {
    const set = new Set(comments.keys());
    for (const key of editing.keys()) set.add(key);
    return Array.from(set).sort((a, b) => parseKey(a).startLine - parseKey(b).startLine);
  }, [comments, editing]);

  // iframeのスクロールに列を追従させる。毎回Reactを通すと重いので、styleを直に書く。
  useEffect(() => {
    const win = frameWindow;
    const inner = innerRef.current;
    if (!win || !inner) return;
    const sync = () => {
      inner.style.transform = `translateY(${-win.scrollY}px)`;
    };
    sync();
    win.addEventListener("scroll", sync, { passive: true });
    return () => win.removeEventListener("scroll", sync);
  }, [frameWindow]);

  // エディタの高さは入力で変わるので、変わったら並べ直す
  useEffect(() => {
    const observer = new ResizeObserver(() => bumpHeight());
    for (const key of keys) {
      const node = itemRefs.current.get(key);
      if (node) observer.observe(node);
    }
    return () => observer.disconnect();
  }, [keys]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: layoutVersionとheightVersionは測り直す合図
  useLayoutEffect(() => {
    const win = frameWindow;
    const inner = innerRef.current;
    if (!win || !inner) return;
    const lines = targets.map((t) => t.line);
    const placed = keys.map((key) => {
      const { startLine } = parseKey(key);
      const anchor = targets[findAnchorIndex(lines, startLine)]?.el;
      const anchorTop = anchor ? anchor.getBoundingClientRect().top + win.scrollY : 0;
      return { key, anchorTop, height: itemRefs.current.get(key)?.offsetHeight ?? 0 };
    });
    placed.sort((a, b) => a.anchorTop - b.anchorTop);
    const tops = stackTops(placed, GAP_PX);
    placed.forEach(({ key }, index) => {
      const node = itemRefs.current.get(key);
      if (node) node.style.top = `${tops[index]}px`;
    });
    inner.style.transform = `translateY(${-win.scrollY}px)`;
  }, [frameWindow, targets, keys, layoutVersion, heightVersion]);

  // 列の上でホイールを回したら、HTMLのほうをスクロールさせる(列は自分ではスクロールしない)
  const handleWheel = (event: WheelEvent) => {
    frameWindow?.scrollBy({ top: event.deltaY, left: 0 });
  };

  return (
    <div
      className="mdecho-html-comment-column relative min-h-0 w-full flex-1 overflow-clip"
      onWheel={handleWheel}
    >
      <div ref={innerRef} className="absolute inset-x-0 top-0">
        {keys.map((key) => {
          const { startLine, endLine } = parseKey(key);
          const isEditing = editing.has(key);
          return (
            <div
              key={key}
              ref={(node) => {
                if (node) itemRefs.current.set(key, node);
                else itemRefs.current.delete(key);
              }}
              className={`mdecho-comment-slot absolute inset-x-0 rounded-box transition-shadow ${
                activeKey === key ? "ring-2 ring-primary/40" : ""
              }`}
              onClick={(event) => {
                focusLine(startLine);
                if (isEditing || readMode) return;
                if (!(event.target as Element).closest(".mdecho-comment-view")) return;
                const selection = window.getSelection();
                if (selection && !selection.isCollapsed && selection.toString().trim() !== "") {
                  return;
                }
                openEditor(startLine, endLine);
              }}
            >
              <CommentSlot
                commentKey={key}
                comment={comments.get(key)}
                editingInitialText={editing.get(key)}
                pendingQuote={pendingQuote}
                onSave={(text) => save(key, text)}
                onCancel={() => cancelEditing(key)}
                onDelete={() => deleteComment(key)}
                onFocus={() => activateEditor(key)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
