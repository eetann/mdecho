import { Check, Copy, WrapText } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CodeBlockHandle } from "../hooks/useCodeBlocks.ts";

const COPIED_LABEL_DURATION_MS = 1500;

type CopyState = "idle" | "copied" | "failed";

function CodeCopyButton({ handle }: { handle: CodeBlockHandle }) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  async function handleClick() {
    try {
      await navigator.clipboard.writeText(handle.getText());
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopyState("idle"), COPIED_LABEL_DURATION_MS);
  }

  const Icon = copyState === "copied" ? Check : Copy;
  const label =
    copyState === "copied"
      ? "コピーしました"
      : copyState === "failed"
        ? "コピーに失敗しました"
        : "コードをコピー";

  return (
    <button
      type="button"
      className="mdecho-code-copy btn btn-square btn-xs btn-ghost text-base-content/60 hover:text-base-content"
      data-state={copyState}
      title={label}
      aria-label={label}
      onClick={handleClick}
    >
      <Icon size={14} aria-hidden="true" />
    </button>
  );
}

/** documentで聞いているEnter(コメントを開く)に取られず、次のEnterで押し直されもしないようにする */
const KEEP_KEYS_ON_BODY = {
  onMouseDown: (event: MouseEvent) => event.preventDefault(),
  onKeyDown: (event: KeyboardEvent) => {
    if (event.key === "Enter") event.stopPropagation();
  },
};

function CodeWrapButton({ handle }: { handle: CodeBlockHandle }) {
  const label = handle.wrapped ? "折り返しをやめる" : "長い行を折り返す";
  return (
    <button
      type="button"
      className="mdecho-code-copy mdecho-code-wrap-toggle btn btn-square btn-xs btn-ghost text-base-content/60 hover:text-base-content"
      data-state="idle"
      aria-pressed={handle.wrapped}
      title={label}
      aria-label="長い行を折り返す"
      {...KEEP_KEYS_ON_BODY}
      onClick={handle.toggleWrapped}
    >
      <WrapText size={14} aria-hidden="true" />
    </button>
  );
}

function CodeExpandButton({ handle }: { handle: CodeBlockHandle }) {
  if (!handle.long) return null;
  const comments = handle.commentCount > 0 ? `、コメント${handle.commentCount}件` : "";
  return (
    <button
      type="button"
      className="mdecho-code-expand btn btn-ghost btn-xs btn-block text-base-content/60 hover:text-base-content"
      aria-expanded={!handle.clipped}
      {...KEEP_KEYS_ON_BODY}
      onClick={handle.toggleExpanded}
    >
      {handle.clipped ? `全体を開く(${handle.lineCount}行${comments})` : "高さを制限する"}
    </button>
  );
}

/** useCodeBlocksが用意した各コードブロックの外枠に、ボタンをportalでマウントする。 */
export function CodeCopyButtons({ codeBlocks }: { codeBlocks: CodeBlockHandle[] }) {
  return (
    <>
      {codeBlocks.map((block) =>
        createPortal(
          <>
            <CodeWrapButton handle={block} />
            <CodeCopyButton handle={block} />
          </>,
          block.toolsHost,
          `tools-${block.id}`,
        ),
      )}
      {codeBlocks.map((block) =>
        createPortal(<CodeExpandButton handle={block} />, block.footHost, `foot-${block.id}`),
      )}
    </>
  );
}
