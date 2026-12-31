import { type RefObject, useLayoutEffect, useState } from "react";
import {
  CLIPPED_CLASS,
  CODE_EVENT,
  isLongCodeBlock,
  setExpanded,
  setupCodeBlocks,
  setWrapped,
  updateClip,
  WRAPPED_CLASS,
} from "../lib/code-block.ts";

export interface CodeBlockHandle {
  id: string;
  /** 右上のボタンをportalでマウントするための空div */
  toolsHost: HTMLElement;
  /** 全体を開閉するボタンをportalでマウントするための、ブロックの下の空div */
  footHost: HTMLElement;
  /** コードブロックの中身を、Markdownに書かれたとおりのテキストで返す */
  getText: () => string;
  wrapped: boolean;
  /** 高さの上限を超える長さか */
  long: boolean;
  clipped: boolean;
  lineCount: number;
  commentCount: number;
  toggleWrapped: () => void;
  toggleExpanded: () => void;
}

interface CodeBlockParts {
  wrap: HTMLElement;
  pre: HTMLElement;
}

/**
 * コードの各行(Shikiの`.line`)だけを拾って改行でつなぐ。
 * preの中には行の直後にコメントスロットが差し込まれるため、pre.textContentを
 * そのまま使うとコメントの文面まで混ざってしまう。コメント本文に含まれるコードの`.line`も
 * 拾わないよう、code直下の子だけを見る。
 */
function readCodeText(pre: HTMLElement): string {
  const code = pre.querySelector(":scope > code");
  if (!code) return pre.textContent ?? "";
  return Array.from(code.children)
    .filter((child) => child.classList.contains("line"))
    .map((line) => line.textContent ?? "")
    .join("\n");
}

function countComments(pre: HTMLElement): number {
  return pre.querySelectorAll(":scope > code > .mdecho-comment-slot").length;
}

function wrapCodeBlock(
  pre: HTMLElement,
): CodeBlockParts & { toolsHost: HTMLElement; footHost: HTMLElement } {
  const wrap = document.createElement("div");
  wrap.className = "mdecho-code-wrap";
  const toolsHost = document.createElement("div");
  toolsHost.className = "mdecho-code-tools";
  pre.parentElement?.insertBefore(wrap, pre);
  const footHost = document.createElement("div");
  footHost.className = "mdecho-code-foot";
  wrap.append(pre, toolsHost, footHost);
  return { wrap, pre, toolsHost, footHost };
}

function unwrapCodeBlock({ wrap, pre }: CodeBlockParts): void {
  wrap.parentElement?.insertBefore(pre, wrap);
  wrap.remove();
}

/**
 * markdown-body(生HTML)内の各コードブロックを外枠divで包み、
 * React側からコピーや折り返しのボタンを載せるためのハンドルを返す。
 * preは横スクロールするため、ボタンをpreの中に置くとスクロールと一緒に流れてしまう。
 * 外枠に置けばスクロール位置に関係なく右上に留まる。
 *
 * htmlは、本文が差し替わったときに包み直すための依存値としてのみ使う。
 */
export function useCodeBlocks(
  markdownBodyRef: RefObject<HTMLElement | null>,
  html: string,
  relPath: string,
): CodeBlockHandle[] {
  const [handles, setHandles] = useState<CodeBlockHandle[]>([]);

  useLayoutEffect(() => {
    const root = markdownBodyRef.current;
    if (!root) return;

    const blocks = setupCodeBlocks(root, relPath).map((pre) => ({
      ...wrapCodeBlock(pre),
      comments: 0,
    }));
    if (blocks.length === 0) return;

    function publish() {
      setHandles(
        blocks.map(({ wrap, pre, toolsHost, footHost, comments }, index) => ({
          id: String(index),
          toolsHost,
          footHost,
          getText: () => readCodeText(pre),
          wrapped: pre.classList.contains(WRAPPED_CLASS),
          long: isLongCodeBlock(pre) === true,
          clipped: pre.classList.contains(CLIPPED_CLASS),
          lineCount: pre.querySelectorAll(":scope > code > .line").length,
          commentCount: comments,
          toggleWrapped: () => setWrapped(pre, relPath, !pre.classList.contains(WRAPPED_CLASS)),
          toggleExpanded: () => {
            const expand = pre.classList.contains(CLIPPED_CLASS);
            setExpanded(pre, relPath, expand);
            // 閉じると下の内容が上がってくるので、読んでいたブロックを見失わないようにする
            if (!expand) wrap.scrollIntoView({ block: "nearest" });
          },
        })),
      );
    }

    // 中身の高さは、幅や文字サイズ、節の開閉、コメントの追加で変わる
    const resizeObserver = new ResizeObserver((entries) => {
      for (const block of blocks) {
        if (!entries.some((entry) => entry.target.parentElement === block.pre)) continue;
        const comments = countComments(block.pre);
        // 増えたコメントが隠れた部分に入らないよう、全体を開く
        if (comments > block.comments && isLongCodeBlock(block.pre)) {
          setExpanded(block.pre, relPath, true);
        } else {
          updateClip(block.pre, relPath);
        }
        block.comments = comments;
      }
      publish();
    });
    for (const { pre } of blocks) {
      const code = pre.querySelector(":scope > code");
      if (code) resizeObserver.observe(code);
    }

    // ブラウザのページ内検索などは隠れた行へ中だけをスクロールするので、代わりに全体を開く
    function handleScroll(event: Event) {
      const pre = event.currentTarget as HTMLElement;
      if (!pre.classList.contains(CLIPPED_CLASS) || pre.scrollTop === 0) return;
      pre.scrollTop = 0;
      setExpanded(pre, relPath, true);
    }
    for (const { pre } of blocks) pre.addEventListener("scroll", handleScroll);

    publish();
    document.addEventListener(CODE_EVENT, publish);

    return () => {
      document.removeEventListener(CODE_EVENT, publish);
      resizeObserver.disconnect();
      for (const block of blocks) {
        block.pre.removeEventListener("scroll", handleScroll);
        unwrapCodeBlock(block);
      }
      setHandles([]);
    };
  }, [markdownBodyRef, html, relPath]);

  return handles;
}
