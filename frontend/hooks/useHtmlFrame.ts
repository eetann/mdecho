import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import {
  HTML_LINE_ATTR,
  HTML_LINE_END_ATTR,
  type LineItem,
  pickLineTargets,
} from "../lib/html-targets.ts";
import { isDialogOpen } from "../lib/modal.ts";
import { isEditableTarget } from "./useCursorLine.tsx";

export interface HtmlTarget {
  el: Element;
  line: number;
  lineEnd: number;
}

export interface HtmlSelection {
  startLine: number;
  endLine: number;
  text: string;
  /** 親の画面のビューポート座標(引用ボタンの位置合わせに使う) */
  rect: DOMRect;
}

export const HTML_CURSOR_ATTR = "data-mdecho-cursor";
export const HTML_COMMENTED_ATTR = "data-mdecho-commented";
export const HTML_ACTIVE_ATTR = "data-mdecho-active";

const STYLE_ID = "mdecho-frame-style";
const SCROLL_KEY_PREFIX = "mdecho:htmlScroll:";

/**
 * iframeのHTMLへ差し込む印のスタイル。HTMLの見た目を変えないよう、outlineだけで示す。
 * daisyUIの色変数はiframeの中に無いので、色は直に書く。
 */
const FRAME_CSS = `
[${HTML_COMMENTED_ATTR}] { outline: 2px dashed rgba(217, 119, 6, 0.7) !important; outline-offset: 2px !important; }
[${HTML_ACTIVE_ATTR}] { outline: 2px solid rgba(217, 119, 6, 0.9) !important; outline-offset: 2px !important; }
[${HTML_CURSOR_ATTR}] { outline: 2px solid rgba(37, 99, 235, 0.75) !important; outline-offset: 2px !important; }
`;

/** Enterで自分の動作をする要素。フォーカスがここにあるときはコメントを開かない */
const INTERACTIVE_SELECTOR = "a[href],button,summary,select,[role=button],[role=link]";

function lineOf(el: Element, attr: string): number {
  return Number(el.getAttribute(attr));
}

function toTarget(el: Element): HtmlTarget {
  const line = lineOf(el, HTML_LINE_ATTR);
  const lineEnd = lineOf(el, HTML_LINE_END_ATTR);
  return { el, line, lineEnd: Number.isFinite(lineEnd) && lineEnd >= line ? lineEnd : line };
}

function collectTargets(doc: Document): HtmlTarget[] {
  if (!doc.body) return [];
  const items: LineItem<Element>[] = [];
  for (const el of Array.from(doc.body.querySelectorAll(`[${HTML_LINE_ATTR}]`))) {
    // display:noneなどで画面に出ていない要素は、カーソルを置いても見えない
    if (el.getClientRects().length === 0) continue;
    items.push({ line: lineOf(el, HTML_LINE_ATTR), item: el });
  }
  return pickLineTargets(items).map(({ item }) => toTarget(item));
}

/** 要素を含む、行番号の付いた一番内側の要素(JSが後から作った要素なら、その親) */
function closestLined(node: Node | null): Element | null {
  const el = node?.nodeType === 1 ? (node as Element) : (node?.parentElement ?? null);
  return el?.closest(`[${HTML_LINE_ATTR}]`) ?? null;
}

function isInteractive(el: Element | null): boolean {
  return !!el?.closest(INTERACTIVE_SELECTOR);
}

/**
 * HTMLを表示するiframeの中に、Markdownと同じカーソル(j/k)とコメントの書き始め
 * (ダブルクリック・Enter・選択して引用)を付ける。
 * iframeは同一オリジンなので、中のDOMを親から直接触る。HTMLのDOMには印の属性しか足さない。
 */
export function useHtmlFrame({
  iframeRef,
  relPath,
  readMode,
  openEditor,
}: {
  iframeRef: RefObject<HTMLIFrameElement | null>;
  relPath: string;
  readMode: boolean;
  openEditor: (startLine: number, endLine: number, sentenceIndex?: number, text?: string) => void;
}) {
  const [frameWindow, setFrameWindow] = useState<Window | null>(null);
  const [targets, setTargets] = useState<HtmlTarget[]>([]);
  /** 要素の位置が変わったかもしれないときに増やす。コメントの位置を測り直す合図 */
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [selection, setSelection] = useState<HtmlSelection | null>(null);

  const targetsRef = useRef<HtmlTarget[]>([]);
  const cursorElRef = useRef<Element | null>(null);
  const readModeRef = useRef(readMode);
  readModeRef.current = readMode;
  const openEditorRef = useRef(openEditor);
  openEditorRef.current = openEditor;

  const handleLoad = useCallback(() => {
    setFrameWindow(iframeRef.current?.contentWindow ?? null);
  }, [iframeRef]);

  const setCursorTo = useCallback((target: HtmlTarget | undefined, scroll: boolean) => {
    if (!target) return;
    cursorElRef.current?.removeAttribute(HTML_CURSOR_ATTR);
    cursorElRef.current = target.el;
    target.el.setAttribute(HTML_CURSOR_ATTR, "");
    if (scroll) target.el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);

  /** 開始行がlineのtarget(無ければその行を含む一番近いもの)へカーソルを移す */
  const setCursorByLine = useCallback(
    (line: number) => {
      const list = targetsRef.current;
      const exact = list.find((t) => t.line === line);
      const containing = list.filter((t) => t.line <= line && line <= t.lineEnd).at(-1);
      setCursorTo(exact ?? containing, true);
    },
    [setCursorTo],
  );

  const clearSelection = useCallback(() => {
    frameWindow?.getSelection()?.removeAllRanges();
    setSelection(null);
  }, [frameWindow]);

  useEffect(() => {
    const win = frameWindow;
    const doc = win?.document;
    if (!win || !doc) return;

    if (!doc.getElementById(STYLE_ID)) {
      const style = doc.createElement("style");
      style.id = STYLE_ID;
      style.textContent = FRAME_CSS;
      (doc.head ?? doc.documentElement).appendChild(style);
    }

    let frame = 0;
    const refresh = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const collected = collectTargets(doc);
        targetsRef.current = collected;
        setTargets(collected);
        setLayoutVersion((v) => v + 1);
        // カーソルを置いていた要素がJSの再描画で消えたら、同じ行の要素へ置き直す
        const cursorEl = cursorElRef.current;
        if (cursorEl && !cursorEl.isConnected) {
          cursorElRef.current = null;
          const line = lineOf(cursorEl, HTML_LINE_ATTR);
          setCursorTo(collected.find((t) => t.line === line) ?? collected[0], false);
        } else if (!cursorEl) {
          setCursorTo(collected[0], false);
        }
      });
    };
    refresh();

    // HTML側のJSが要素を足したり出し入れしたりするので、そのたびに集め直す
    const mutationObserver = new MutationObserver(refresh);
    mutationObserver.observe(doc.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "hidden", "open"],
    });
    const resizeObserver = new ResizeObserver(() => setLayoutVersion((v) => v + 1));
    resizeObserver.observe(doc.documentElement);
    if (doc.body) resizeObserver.observe(doc.body);

    // ライブリロードで読み直しても、読んでいた位置に戻す
    const scrollKey = `${SCROLL_KEY_PREFIX}${relPath}`;
    try {
      const stored = Number(sessionStorage.getItem(scrollKey));
      if (stored > 0) win.scrollTo(0, stored);
    } catch {
      // sessionStorageが使えない環境は無視
    }
    const handleScroll = () => {
      setSelection(null);
      try {
        sessionStorage.setItem(scrollKey, String(win.scrollY));
      } catch {
        // 同上
      }
    };

    const targetFor = (node: Node | null): HtmlTarget | undefined => {
      const el = closestLined(node);
      if (!el) return undefined;
      const line = lineOf(el, HTML_LINE_ATTR);
      return targetsRef.current.find((t) => t.line === line);
    };

    const handleClick = (event: MouseEvent) => {
      const target = targetFor(event.target as Node | null);
      if (target) setCursorTo(target, false);

      // HTMLの中のリンクで別のページへ移るときは、iframeの中ではなくmdechoの画面ごと移る。
      // そのままだとiframeの中にmdechoの画面が入れ子で開いてしまう。
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      // iframeの中の要素は親のHTMLAnchorElementのinstanceではないので、タグ名で見分ける
      const found = (event.target as Element | null)?.closest?.("a[href]");
      if (!found || found.tagName !== "A") return;
      const anchor = found as HTMLAnchorElement;
      if (anchor.target !== "" && anchor.target !== "_self") return;
      const url = new URL(anchor.href);
      if (url.origin !== win.location.origin) {
        event.preventDefault();
        window.open(url.href, "_blank", "noopener");
        return;
      }
      if (url.pathname === win.location.pathname && url.hash !== "") return;
      event.preventDefault();
      window.location.href = url.pathname + url.hash;
    };

    const handleDoubleClick = (event: MouseEvent) => {
      if (readModeRef.current) return;
      const target = targetFor(event.target as Node | null);
      if (!target) return;
      win.getSelection()?.removeAllRanges();
      setSelection(null);
      setCursorTo(target, false);
      openEditorRef.current(target.line, target.lineEnd);
    };

    const handleKeydown = (event: KeyboardEvent, activeElement: Element | null) => {
      if (event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(activeElement)) return;
      if (isDialogOpen()) return;
      const list = targetsRef.current;
      const index = list.findIndex((t) => t.el === cursorElRef.current);
      if (event.key === "j" || event.key === "k") {
        event.preventDefault();
        const next = index === -1 ? 0 : index + (event.key === "j" ? 1 : -1);
        setCursorTo(list[Math.max(0, Math.min(next, list.length - 1))], true);
      } else if (event.key === "Enter") {
        if (readModeRef.current || isInteractive(activeElement)) return;
        const target = list[index];
        if (!target) return;
        event.preventDefault();
        openEditorRef.current(target.line, target.lineEnd);
      }
    };
    const handleFrameKeydown = (event: KeyboardEvent) => handleKeydown(event, doc.activeElement);
    const handleParentKeydown = (event: KeyboardEvent) =>
      handleKeydown(event, document.activeElement);

    const handleSelectionChange = () => {
      const current = win.getSelection();
      if (readModeRef.current || !current || current.isCollapsed || current.rangeCount === 0) {
        setSelection(null);
        return;
      }
      const text = current.toString();
      const range = current.getRangeAt(0);
      const startEl = closestLined(range.startContainer);
      const endEl = closestLined(range.endContainer);
      if (text.trim() === "" || !startEl || !endEl) {
        setSelection(null);
        return;
      }
      const startLine = lineOf(startEl, HTML_LINE_ATTR);
      const endLine = Math.max(startLine, toTarget(endEl).lineEnd);
      const inner = range.getBoundingClientRect();
      const frameRect = iframeRef.current?.getBoundingClientRect();
      const rect = new DOMRect(
        inner.left + (frameRect?.left ?? 0),
        inner.top + (frameRect?.top ?? 0),
        inner.width,
        inner.height,
      );
      setSelection({ startLine, endLine, text, rect });
    };

    win.addEventListener("scroll", handleScroll, { passive: true });
    doc.addEventListener("click", handleClick);
    doc.addEventListener("dblclick", handleDoubleClick);
    doc.addEventListener("keydown", handleFrameKeydown);
    doc.addEventListener("selectionchange", handleSelectionChange);
    document.addEventListener("keydown", handleParentKeydown);
    return () => {
      cancelAnimationFrame(frame);
      mutationObserver.disconnect();
      resizeObserver.disconnect();
      win.removeEventListener("scroll", handleScroll);
      doc.removeEventListener("click", handleClick);
      doc.removeEventListener("dblclick", handleDoubleClick);
      doc.removeEventListener("keydown", handleFrameKeydown);
      doc.removeEventListener("selectionchange", handleSelectionChange);
      document.removeEventListener("keydown", handleParentKeydown);
    };
  }, [frameWindow, relPath, iframeRef, setCursorTo]);

  useEffect(() => {
    if (readMode) setSelection(null);
  }, [readMode]);

  return {
    handleLoad,
    frameWindow,
    targets,
    layoutVersion,
    selection,
    clearSelection,
    setCursorByLine,
  };
}
