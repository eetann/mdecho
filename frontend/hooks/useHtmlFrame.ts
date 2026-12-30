import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  HTML_CONTENT_LINE_ATTR,
  HTML_LINE_ATTR,
  HTML_LINE_END_ATTR,
  type LineItem,
  pickLineTargets,
  splitTextLines,
  UNFOCUSABLE_TAGS,
} from "../lib/html-targets.ts";
import { isDialogOpen } from "../lib/modal.ts";
import { isEditableTarget } from "./useCursorLine.tsx";

export interface HtmlTarget {
  /** 行番号の付いた要素。preの1行なら、そのpre */
  el: Element;
  line: number;
  lineEnd: number;
  /** preの1行のときだけ。その行のテキストの範囲 */
  range?: Range;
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

export type MarkKind = "cursor" | "commented" | "active";

const MARK_ATTRS: Record<MarkKind, string> = {
  cursor: HTML_CURSOR_ATTR,
  commented: HTML_COMMENTED_ATTR,
  active: HTML_ACTIVE_ATTR,
};
/** preの1行には属性を付けられないので、CSS Custom Highlight APIで印を付ける。数字は重なったときの優先度 */
const MARK_HIGHLIGHTS: Record<MarkKind, { name: string; priority: number }> = {
  cursor: { name: "mdecho-cursor", priority: 2 },
  commented: { name: "mdecho-commented", priority: 0 },
  active: { name: "mdecho-active", priority: 1 },
};

const XHTML_NS = "http://www.w3.org/1999/xhtml";
const STYLE_ID = "mdecho-frame-style";
const SCROLL_KEY_PREFIX = "mdecho:htmlScroll:";

/**
 * iframeのHTMLへ差し込む印のスタイル。HTMLの見た目を変えないよう、outlineだけで示す。
 * daisyUIの色変数はiframeの中に無いので、既定のaccent(コメント)とprimary(カーソル)を直に書く。
 */
const FRAME_CSS = `
[${HTML_COMMENTED_ATTR}] { outline: 2px dashed rgba(161, 42, 118, 0.7) !important; outline-offset: 2px !important; }
[${HTML_ACTIVE_ATTR}] { outline: 2px solid rgba(161, 42, 118, 0.9) !important; outline-offset: 2px !important; }
[${HTML_CURSOR_ATTR}] { outline: 2px solid rgba(0, 112, 124, 0.75) !important; outline-offset: 2px !important; }
::highlight(${MARK_HIGHLIGHTS.commented.name}) { background-color: rgba(161, 42, 118, 0.18); }
::highlight(${MARK_HIGHLIGHTS.active.name}) { background-color: rgba(161, 42, 118, 0.35); }
::highlight(${MARK_HIGHLIGHTS.cursor.name}) { background-color: rgba(0, 112, 124, 0.25); }
`;

interface HighlightLike {
  priority: number;
  add(range: Range): void;
  delete(range: Range): boolean;
}
interface HighlightWindow {
  CSS?: { highlights?: Map<string, HighlightLike> };
  Highlight?: new () => HighlightLike;
}

/** iframeのwindowのHighlight。対応していないブラウザではundefined(preの行に印が出ないだけ) */
function highlightOf(target: HtmlTarget, kind: MarkKind): HighlightLike | undefined {
  const win = target.el.ownerDocument.defaultView as (Window & HighlightWindow) | null;
  const registry = win?.CSS?.highlights;
  if (!registry || !win?.Highlight) return undefined;
  const { name, priority } = MARK_HIGHLIGHTS[kind];
  let highlight = registry.get(name);
  if (!highlight) {
    highlight = new win.Highlight();
    highlight.priority = priority;
    registry.set(name, highlight);
  }
  return highlight;
}

export function addMark(target: HtmlTarget, kind: MarkKind) {
  if (target.range) highlightOf(target, kind)?.add(target.range);
  else target.el.setAttribute(MARK_ATTRS[kind], "");
}

export function removeMark(target: HtmlTarget, kind: MarkKind) {
  if (target.range) highlightOf(target, kind)?.delete(target.range);
  else target.el.removeAttribute(MARK_ATTRS[kind]);
}

/** コメントの位置合わせに使う、targetの見えている範囲 */
export function targetRect(target: HtmlTarget): DOMRect {
  return (target.range ?? target.el).getBoundingClientRect();
}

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

/**
 * 要素そのものにカーソルを置くか。表やリストの全体、文章の中のリンクや強調には置かない。
 * 文章の中の要素は、それを含むブロック(段落や項目)のほうを選ばせる。
 * SVGの中の図形はdisplayがinlineでも図の部品なので、HTMLの要素だけを見る。
 */
function isFocusable(el: Element, win: Window): boolean {
  if (UNFOCUSABLE_TAGS.has(el.localName)) return false;
  if (el.namespaceURI !== XHTML_NS) return true;
  const container = el.parentElement?.closest(`[${HTML_LINE_ATTR}]`);
  return !(container && win.getComputedStyle(el).display === "inline");
}

/**
 * preの中身を1行ずつのtargetにする。行番号はサーバーが付けた中身の開始行から、改行を数えて決める。
 * シンタックスハイライトのJSが中身を組み替えても、テキストが同じなら行は変わらない。
 */
function preLineTargets(pre: Element): HtmlTarget[] {
  if (!pre.hasAttribute(HTML_CONTENT_LINE_ATTR)) return [];
  const base = lineOf(pre, HTML_CONTENT_LINE_ATTR);
  if (!Number.isFinite(base)) return [];
  const doc = pre.ownerDocument;
  const nodes: Text[] = [];
  const walker = doc.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  return splitTextLines(nodes.map((node) => node.data)).map(({ index, start, end }) => {
    const range = doc.createRange();
    range.setStart(nodes[start.segment] as Text, start.offset);
    range.setEnd(nodes[end.segment] as Text, end.offset);
    return { el: pre, line: base + index, lineEnd: base + index, range };
  });
}

function collectTargets(doc: Document): HtmlTarget[] {
  const win = doc.defaultView;
  if (!doc.body || !win) return [];
  const items: LineItem<HtmlTarget>[] = [];
  for (const el of Array.from(doc.body.querySelectorAll(`[${HTML_LINE_ATTR}]`))) {
    // preの中の要素は、preの行として扱う
    if (el.parentElement?.closest("pre")) continue;
    // display:noneなどで画面に出ていない要素は、カーソルを置いても見えない
    if (el.getClientRects().length === 0) continue;
    if (!isFocusable(el, win)) continue;
    const lines = el.localName === "pre" ? preLineTargets(el) : [];
    if (lines.length > 0) {
      for (const target of lines) items.push({ line: target.line, item: target });
      continue;
    }
    const target = toTarget(el);
    items.push({ line: target.line, item: target });
  }
  return pickLineTargets(items).map(({ item }) => item);
}

/** preの行のtargetのうち、縦位置yに一番近いもの */
function nearestLineAt(lines: readonly HtmlTarget[], y: number): HtmlTarget | undefined {
  let best: HtmlTarget | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const target of lines) {
    const rect = targetRect(target);
    const distance = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
    if (distance < bestDistance) {
      best = target;
      bestDistance = distance;
    }
  }
  return best;
}

function scrollTargetIntoView(target: HtmlTarget) {
  if (!target.range) {
    target.el.scrollIntoView({ block: "nearest", inline: "nearest" });
    return;
  }
  const win = target.el.ownerDocument.defaultView;
  if (!win) return;
  const rect = target.range.getBoundingClientRect();
  const margin = 8;
  if (rect.top < 0) win.scrollBy({ top: rect.top - margin, left: 0 });
  else if (rect.bottom > win.innerHeight) {
    win.scrollBy({ top: rect.bottom - win.innerHeight + margin, left: 0 });
  }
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
  const cursorRef = useRef<HtmlTarget | null>(null);
  const readModeRef = useRef(readMode);
  const openEditorRef = useRef(openEditor);
  // iframeの中のイベントから、描画し終えた時点の最新の値を読めるようにする
  useLayoutEffect(() => {
    readModeRef.current = readMode;
    openEditorRef.current = openEditor;
  }, [readMode, openEditor]);

  const handleLoad = useCallback(() => {
    setFrameWindow(iframeRef.current?.contentWindow ?? null);
  }, [iframeRef]);

  const setCursorTo = useCallback((target: HtmlTarget | undefined, scroll: boolean) => {
    if (!target) return;
    if (cursorRef.current) removeMark(cursorRef.current, "cursor");
    cursorRef.current = target;
    addMark(target, "cursor");
    if (scroll) scrollTargetIntoView(target);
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
        // 集め直したtargetへカーソルを移し替える。JSの再描画で要素が消えていたら、同じ行の要素へ置き直す
        const cursor = cursorRef.current;
        if (!cursor) {
          setCursorTo(collected[0], false);
        } else {
          const same =
            collected.find((t) => t.el === cursor.el && t.line === cursor.line) ??
            collected.find((t) => t.line === cursor.line);
          if (same) setCursorTo(same, false);
          else if (!cursor.el.isConnected) setCursorTo(collected[0], false);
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

    const preLinesOf = (el: Element | null): HtmlTarget[] => {
      const pre = el?.closest("pre");
      return pre ? targetsRef.current.filter((t) => t.el === pre && t.range) : [];
    };

    /**
     * 押された位置のtarget。カーソルを置かない要素(文章の中のリンクなど)なら、それを含む外側の要素。
     * 同じ行で始まる外側の要素に代表させている要素なら、その代表。
     */
    const targetFor = (node: Node | null, y: number): HtmlTarget | undefined => {
      const list = targetsRef.current;
      const el = closestLined(node);
      const lines = preLinesOf(el);
      if (lines.length > 0) return nearestLineAt(lines, y);
      for (let cur = el; cur; cur = closestLined(cur.parentElement)) {
        const line = lineOf(cur, HTML_LINE_ATTR);
        const found = list.find((t) => t.el === cur) ?? list.find((t) => t.line === line);
        if (found) return found;
      }
      return undefined;
    };

    /** 選択範囲の端が元ファイルの何行目か。preの中なら、その行 */
    const lineAtPoint = (node: Node, offset: number, edge: "start" | "end"): number | undefined => {
      const el = closestLined(node);
      if (!el) return undefined;
      const lines = preLinesOf(el);
      if (lines.length > 0) {
        // 端より前で始まる行のうち、最後のもの
        let found = lines[0] as HtmlTarget;
        for (const target of lines) {
          if (target.range && target.range.comparePoint(node, offset) >= 0) found = target;
        }
        return found.line;
      }
      return edge === "start" ? lineOf(el, HTML_LINE_ATTR) : toTarget(el).lineEnd;
    };

    const handleClick = (event: MouseEvent) => {
      const target = targetFor(event.target as Node | null, event.clientY);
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
      const target = targetFor(event.target as Node | null, event.clientY);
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
      const index = list.indexOf(cursorRef.current as HtmlTarget);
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
      const startLine = lineAtPoint(range.startContainer, range.startOffset, "start");
      const endLine = lineAtPoint(range.endContainer, range.endOffset, "end");
      if (text.trim() === "" || startLine === undefined || endLine === undefined) {
        setSelection(null);
        return;
      }
      const inner = range.getBoundingClientRect();
      const frameRect = iframeRef.current?.getBoundingClientRect();
      const rect = new DOMRect(
        inner.left + (frameRect?.left ?? 0),
        inner.top + (frameRect?.top ?? 0),
        inner.width,
        inner.height,
      );
      setSelection({ startLine, endLine: Math.max(startLine, endLine), text, rect });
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

  // 選択したままモードを切り替えたときに、引用ボタンが出しっぱなしにならないようにする
  const [prevReadMode, setPrevReadMode] = useState(readMode);
  if (readMode !== prevReadMode) {
    setPrevReadMode(readMode);
    if (readMode) setSelection(null);
  }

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
