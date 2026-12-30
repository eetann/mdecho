import { useEffect, useState } from "react";
import { formatLineRef } from "../lib/line-ref.ts";

export function CommentView({
  startLine,
  endLine,
  text,
  originalText,
  outdated = false,
}: {
  startLine: number;
  endLine: number;
  text: string;
  /** outdatedのときに、コメントを付けた時点の原文として見せる */
  originalText?: string;
  /** 本文が書き換わって付け先を失ったコメント。クリックで編集できないので見た目も変える */
  outdated?: boolean;
}) {
  const [rendered, setRendered] = useState<{ text: string; html: string } | null>(null);
  // 文面を書き換えた直後に、前の文面のHTMLを見せない
  const renderedHtml = rendered?.text === text ? rendered.html : null;

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const response = await fetch("/api/render-comment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        });
        if (!response.ok) return;
        const data = (await response.json()) as { html: string };
        if (!cancelled) setRendered({ text, html: data.html });
      } catch {
        // ネットワークエラー時などはプレーンテキスト表示のままにする
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [text]);

  return (
    <div
      className={`mdecho-comment-view border-y pb-2.5 ${
        outdated
          ? "border-base-content/40 bg-base-200"
          : "cursor-pointer border-accent bg-(--mdecho-comment-surface)"
      }`}
    >
      <div className="flex items-center gap-2 text-xs">
        <span
          className={`mdecho-comment-line-ref px-2.5 py-0.5 font-mono font-bold ${
            outdated ? "bg-base-300 text-base-content" : "bg-accent text-accent-content"
          }`}
        >
          {formatLineRef(startLine, endLine)}
        </span>
        {outdated && <span className="text-base-content/70">Outdated</span>}
      </div>
      {originalText !== undefined && (
        <pre className="mdecho-comment-original-text mx-3 mt-2 overflow-x-auto border-l-2 border-base-300 pl-2 font-mono text-xs whitespace-pre-wrap text-base-content/60">
          {originalText}
        </pre>
      )}
      <div className="mdecho-comment-view-body-row px-3 pt-2">
        {renderedHtml === null ? (
          <div className="mdecho-comment-view-body mdecho-comment-view-body-plain">{text}</div>
        ) : (
          <div
            className="mdecho-comment-view-body"
            // biome-ignore lint: サーバーの/api/render-commentが自前パイプラインでレンダリングしたHTML
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        )}
      </div>
    </div>
  );
}
