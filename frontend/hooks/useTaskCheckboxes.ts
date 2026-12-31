import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { trackWrite } from "../lib/pending-write.ts";

// 段落を空行で区切ったリストでは、チェックボックスは項目の最初の<p>の中に入る。
// コメント本文のチェックリストには data-line が付かないので対象にならない。
const CHECKBOX_SELECTOR = [
  'li.task-list-item[data-line] > input[type="checkbox"]',
  'li.task-list-item[data-line] > p > input[type="checkbox"]',
].join(",");

async function postTask(line: number, checked: boolean, hash: string) {
  const response = await fetch("/api/task", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: location.pathname, line, checked, hash }),
  });
  const body = (await response.json()) as { source?: string; hash?: string; message?: string };
  if (!response.ok || body.source === undefined || body.hash === undefined) {
    throw new Error(body.message ?? `HTTP ${response.status}`);
  }
  return { source: body.source, hash: body.hash };
}

/** 本文のチェックリストを押せるようにして、切り替えをファイルに書き込む */
export function useTaskCheckboxes(
  markdownBodyRef: RefObject<HTMLElement | null>,
  bodyHtml: string,
  {
    sourceHash,
    hasOpenEditor,
    applySource,
  }: {
    sourceHash: string;
    /** 書きかけのコメントはリロードで消えるため、その間は切り替えない */
    hasOpenEditor: boolean;
    applySource: (source: string) => void;
  },
) {
  const [error, setError] = useState<string | null>(null);
  const hashRef = useRef(sourceHash);
  const busyRef = useRef(false);
  const latestRef = useRef({ hasOpenEditor, applySource });
  useEffect(() => {
    latestRef.current = { hasOpenEditor, applySource };
  }, [hasOpenEditor, applySource]);

  useEffect(() => {
    const root = markdownBodyRef.current;
    if (!root) return;
    for (const checkbox of root.querySelectorAll<HTMLInputElement>(CHECKBOX_SELECTOR)) {
      checkbox.disabled = false;
      checkbox.setAttribute("aria-label", "チェックを切り替える");
    }

    function handleChange(event: Event) {
      const checkbox = event.target;
      if (!(checkbox instanceof HTMLInputElement) || !checkbox.matches(CHECKBOX_SELECTOR)) return;
      const line = Number(checkbox.closest("li")?.getAttribute("data-line"));
      const { checked } = checkbox;

      function revert(message: string) {
        (checkbox as HTMLInputElement).checked = !checked;
        // フォーカスが残るとj/kなどのキー操作が効かない
        (checkbox as HTMLInputElement).blur();
        setError(message);
      }

      if (busyRef.current) {
        revert("前の書き込みが終わってから、もう一度押してください");
        return;
      }
      if (latestRef.current.hasOpenEditor) {
        revert("コメントの入力中は切り替えられません。保存するか閉じてください");
        return;
      }
      busyRef.current = true;
      setError(null);
      trackWrite(
        postTask(line, checked, hashRef.current)
          .then((result) => {
            hashRef.current = result.hash;
            latestRef.current.applySource(result.source);
          })
          .catch((reason: unknown) => {
            revert(reason instanceof Error ? reason.message : String(reason));
          })
          .finally(() => {
            busyRef.current = false;
          }),
      );
    }

    root.addEventListener("change", handleChange);
    return () => root.removeEventListener("change", handleChange);
  }, [markdownBodyRef, bodyHtml]);

  const clearError = useCallback(() => setError(null), []);
  return { error, clearError };
}
