import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { CODE_EVENT, isClippedAway, revealClipped, setupCodeBlocks } from "../lib/code-block.ts";
import { comparePriority } from "../lib/cursor-priority.ts";
import { findRestoreIndex, formatCursorKey, parseCursorKey } from "../lib/cursor-restore.ts";
import { clampToCursorScope, findCursorScope } from "../lib/cursor-scope.ts";
import { DELETED_SELECTOR, setupDeletedLines } from "../lib/deleted-lines.ts";
import { isInteractiveTarget } from "../lib/interactive-target.ts";
import { computeLineParts, groupIndexAt, positionOfGroupIndex } from "../lib/line-group.ts";
import { getOpenTableModal, isDialogOpen } from "../lib/modal.ts";
import {
  FOLD_EVENT,
  isFoldedAway,
  revealElement,
  setupSections,
  visibleStandIn,
} from "../lib/section-fold.ts";
import { excludeLinesCoveredBySentences } from "../lib/sentence-cover.ts";
import type { DeletedBlock } from "../lib/types.ts";
import { useScrollRestore } from "./useScrollRestore.ts";

const CANDIDATE_SELECTOR =
  "h1,h2,h3,h4,h5,h6,p,li,blockquote,tr,pre .line,hr,.mdecho-sentence,.mdecho-mermaid,.mdecho-frontmatter-row";
const CURSOR_ATTR = "data-mdecho-cursor";
// ファイルをまたいで読み進められるため、カーソル位置も表示中のファイルごとに分けて持つ。
const STORAGE_KEY_PREFIX = "mdecho:cursorLine:";

export interface CursorLineApi {
  targets: Element[];
  getCurrentTarget: () => Element | null;
  getTargetByLine: (line: number) => Element | null;
  getTargetByLineAndSentence: (line: number, sentenceIndex: number) => Element | null;
  getSentenceIndex: (el: Element) => number;
  getTargetForElement: (el: Element | null) => Element | null;
  setCursorToElement: (el: Element) => void;
  /** targetsのindex番目へカーソルを移し、画面の中央に寄せる(離れた変更箇所へ飛ぶときに使う) */
  jumpToIndex: (index: number) => void;
  /** カーソルがtargetsの何番目にいるかを読む。まだ決まっていなければ-1 */
  getCursorIndex: () => number;
  /** カーソルが動いたときに呼ばれるリスナーを登録する。戻り値で解除する */
  subscribeCursorIndex: (listener: () => void) => () => void;
}

const CursorLineContext = createContext<CursorLineApi | null>(null);

export function isEditableTarget(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    (el as HTMLElement).isContentEditable
  );
}

/** URLのフラグメントが指すid。無ければ空文字 */
function hashId(hash: string): string {
  const raw = hash.slice(1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function findHashElement(hash = location.hash): Element | null {
  const id = hashId(hash);
  return id === "" ? null : document.getElementById(id);
}

/** URLのフラグメントが指す見出しがtargetsの何番目かを返す。無ければ-1 */
function findHashIndex(targets: readonly Element[]): number {
  const id = hashId(location.hash);
  return id === "" ? -1 : targets.findIndex((el) => el.id === id);
}

function isReload(): boolean {
  const [entry] = performance.getEntriesByType("navigation");
  return (entry as PerformanceNavigationTiming | undefined)?.type === "reload";
}

function pickWinner(group: Element[]): Element {
  if (group.length === 1) {
    return group[0] as Element;
  }
  const sorted = group.slice().sort((a, b) => {
    const priority = comparePriority(a.tagName, b.tagName);
    if (priority !== 0) return priority;
    if (a.contains(b)) return -1;
    if (b.contains(a)) return 1;
    return 0;
  });
  return sorted[0] as Element;
}

function collectTargets(root: Element): Element[] {
  const all = Array.from(root.querySelectorAll(CANDIDATE_SELECTOR)).filter((el) =>
    el.hasAttribute("data-line"),
  );

  // 句点分割された文(.mdecho-sentence)はそれぞれ個別targetとして扱う。
  // 文と同じ行にある要素(分割された段落の<p>自身など)は、既存のグルーピング対象から除外する。
  const sentences = all.filter((el) => el.classList.contains("mdecho-sentence"));
  const sentenceLines = new Set(sentences.map((el) => Number(el.getAttribute("data-line"))));
  const rest = excludeLinesCoveredBySentences(
    all.filter((el) => !el.classList.contains("mdecho-sentence")),
    sentenceLines,
    (el) => Number(el.getAttribute("data-line")),
  );

  const byLine = new Map<number, Element[]>();
  for (const el of rest) {
    const line = Number(el.getAttribute("data-line"));
    const group = byLine.get(line);
    if (group) {
      group.push(el);
    } else {
      byLine.set(line, [el]);
    }
  }

  const winners = Array.from(byLine.values()).map(pickWinner);

  return [...winners, ...sentences].sort(
    (a, b) => Number(a.getAttribute("data-line")) - Number(b.getAttribute("data-line")),
  );
}

export function CursorLineProvider({
  markdownBodyRef,
  relPath,
  deletions,
  children,
}: {
  markdownBodyRef: RefObject<HTMLElement | null>;
  /** Markdownのあるディレクトリを起点にした、表示中ファイルの相対パス(保存キーに使う) */
  relPath: string;
  /** `--git`のbaseから削除され、本文に差し込む行 */
  deletions: readonly DeletedBlock[];
  children: ReactNode;
}) {
  const [targets, setTargets] = useState<Element[]>([]);
  const targetsRef = useRef<Element[]>([]);
  const cursorIndexRef = useRef(-1);
  // カーソルの移動でProvider全体を再描画すると、行数ぶんの要素を持つ行番号ガターまで
  // 巻き込まれる。カーソル位置を知りたいものだけが再描画されるよう、購読の形で配る。
  const cursorListenersRef = useRef(new Set<() => void>());

  const setCursor = useCallback(
    (index: number, scrollBlock: ScrollLogicalPosition = "nearest") => {
      const currentTargets = targetsRef.current;
      if (currentTargets.length === 0) return;
      const clamped = Math.max(0, Math.min(index, currentTargets.length - 1));
      const previous = currentTargets[cursorIndexRef.current];
      if (cursorIndexRef.current >= 0 && previous) {
        previous.removeAttribute(CURSOR_ATTR);
      }
      cursorIndexRef.current = clamped;
      const el = currentTargets[clamped];
      if (el) {
        // 目次や変更箇所への移動で、行き先が畳んだ節の中にあれば開いてから寄せる
        const root = markdownBodyRef.current;
        if (root) revealElement(root, relPath, el);
        // コードブロックの高さ制限で隠れた行なら、全体を開く
        revealClipped(el, relPath);
        el.setAttribute(CURSOR_ATTR, "");
        el.scrollIntoView({ block: scrollBlock, inline: "nearest" });
        try {
          const line = Number(el.getAttribute("data-line"));
          const lines = currentTargets.map((t) => Number(t.getAttribute("data-line")));
          const part = groupIndexAt(lines, clamped);
          sessionStorage.setItem(`${STORAGE_KEY_PREFIX}${relPath}`, formatCursorKey(line, part));
        } catch {
          // sessionStorageが使えない環境(プライベートブラウジング等)は無視
        }
      }
      for (const listener of cursorListenersRef.current) listener();
    },
    [markdownBodyRef, relPath],
  );

  const moveCursor = useCallback(
    (delta: number) => {
      // 表を拡大している間は、その中の行だけを行き来する。外の行はモーダルの裏に隠れていて、
      // 送っても動いたことが分からない。
      const modal = getOpenTableModal();
      const scope = modal
        ? findCursorScope(targetsRef.current.map((el) => modal.contains(el)))
        : null;
      if (modal && !scope) return;
      if (cursorIndexRef.current === -1) {
        setCursor(scope ? scope.start : 0);
        return;
      }
      // 畳んだ節の中の行は飛ばす。その先に見えている行が無ければ動かない
      let next = cursorIndexRef.current + delta;
      let target = targetsRef.current[next];
      while (target && isFoldedAway(target)) {
        next += delta;
        target = targetsRef.current[next];
      }
      if (!target && !scope) return;
      setCursor(scope ? clampToCursorScope(next, scope) : next);
    },
    [setCursor],
  );

  useLayoutEffect(() => {
    const root = markdownBodyRef.current;
    if (!root) return;

    // カーソルとスクロール位置の復元が畳んだ後の高さで行われるよう、集める前に畳んでおく
    setupSections(root, relPath);
    // 差し込むと高さが変わるので、これもコードブロックの高さ制限やスクロール位置の復元より前に済ませる
    setupDeletedLines(root, deletions);
    setupCodeBlocks(root, relPath);
    const collected = collectTargets(root);
    targetsRef.current = collected;
    setTargets(collected);
    if (collected.length === 0) return;

    // 目次から共有された`#見出し`付きのURLで開いたときは、そこをカーソル位置にする。
    // 本文はReactがマウントしてから描画するため、ブラウザ自身のフラグメント移動は間に合わない。
    const hashIndex = findHashIndex(collected);
    const hashTarget = collected[hashIndex];
    // 目次から飛んだ後はURLに`#見出し`が残る。リロードでは、畳んだ状態の方を残す
    if (!hashTarget || (isReload() && isFoldedAway(hashTarget))) {
      let stored: ReturnType<typeof parseCursorKey> = null;
      try {
        stored = parseCursorKey(sessionStorage.getItem(`${STORAGE_KEY_PREFIX}${relPath}`));
      } catch {
        // sessionStorageが使えない環境(プライベートブラウジング等)は無視
      }
      const lines = collected.map((el) => Number(el.getAttribute("data-line")));
      const parts = computeLineParts(lines);
      const restoreIndex = findRestoreIndex(lines, parts, stored);
      const restored = collected[restoreIndex === -1 ? 0 : restoreIndex];
      setCursor(restored ? collected.indexOf(visibleStandIn(restored)) : 0);
    } else {
      // 共有リンクを開いた直後は見出しが画面外なので、"nearest"ではなく先頭に寄せる。
      setCursor(hashIndex, "start");
    }

    function handleKeydown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(document.activeElement)) return;
      // 表の拡大表示だけは、開いている間もj/kを生かす(moveCursorが表の中に閉じ込める)
      if (isDialogOpen()) return;

      const down = event.key === "ArrowDown" || event.key === "j";
      if (!down && event.key !== "ArrowUp" && event.key !== "k") return;
      event.preventDefault();
      // 行を移した後のEnterはコメントに使う。クリックしたリンクやボタンにフォーカスが残ると取られる
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && isInteractiveTarget(focused)) focused.blur();
      moveCursor(down ? 1 : -1);
    }

    function handleHashChange() {
      const element = findHashElement();
      const hidden = element !== null && isFoldedAway(element);
      if (element && root) revealElement(root, relPath, element);
      const index = findHashIndex(targetsRef.current);
      // 開いていた行き先へのスクロールはブラウザが済ませているので、カーソルだけ合わせる。
      if (index !== -1) setCursor(index);
      // 畳まれていた行き先へはブラウザが動けていないので、開いた後に寄せる
      if (hidden) element.scrollIntoView({ block: "start" });
    }

    // ページ内リンクは、ブラウザが移動する前に行き先を開く。同じ`#見出し`をもう一度押したときは
    // hashchangeが起きないため、クリックで見る
    function handleLinkClick(event: MouseEvent) {
      const anchor = (event.target as Element | null)?.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || !root) return;
      if (anchor.pathname !== location.pathname || anchor.hash === "") return;
      const element = findHashElement(anchor.hash);
      if (element) revealElement(root, relPath, element);
    }

    // 畳んだ中にカーソルがあると、Enterで見えない行にコメントを開いてしまうので見出しへ移す
    function handleFold() {
      const current = targetsRef.current[cursorIndexRef.current];
      if (!current || !isFoldedAway(current)) return;
      setCursor(targetsRef.current.indexOf(visibleStandIn(current)));
    }

    // 全体を閉じてカーソルの行が隠れたら、そのブロックの最初の行へ移す
    function handleCodeChange() {
      const current = targetsRef.current[cursorIndexRef.current];
      if (!current || !isClippedAway(current)) return;
      const pre = current.closest("pre");
      setCursor(targetsRef.current.findIndex((el) => el.closest("pre") === pre));
    }

    document.addEventListener("keydown", handleKeydown);
    document.addEventListener(CODE_EVENT, handleCodeChange);
    window.addEventListener("hashchange", handleHashChange);
    document.addEventListener("click", handleLinkClick, true);
    document.addEventListener(FOLD_EVENT, handleFold);
    return () => {
      document.removeEventListener("click", handleLinkClick, true);
      document.removeEventListener(FOLD_EVENT, handleFold);
      document.removeEventListener("keydown", handleKeydown);
      document.removeEventListener(CODE_EVENT, handleCodeChange);
      window.removeEventListener("hashchange", handleHashChange);
    };
  }, [markdownBodyRef, relPath, deletions, setCursor, moveCursor]);

  // targetsが揃ってから動くよう、上のeffectより後に置く。カーソルの復元が寄せたスクロールを、
  // このフックが読んでいた位置へ置き直す。
  useScrollRestore(relPath, targets);

  const getCurrentTarget = useCallback(
    () => targetsRef.current[cursorIndexRef.current] ?? null,
    [],
  );
  const getTargetByLine = useCallback(
    (line: number) =>
      targetsRef.current.find((el) => Number(el.getAttribute("data-line")) === line) ?? null,
    [],
  );
  const getTargetByLineAndSentence = useCallback((line: number, sentenceIndex: number) => {
    const lines = targetsRef.current.map((el) => Number(el.getAttribute("data-line")));
    const position = positionOfGroupIndex(lines, line, sentenceIndex);
    return position === null ? null : (targetsRef.current[position] ?? null);
  }, []);
  const getSentenceIndex = useCallback((el: Element) => {
    const position = targetsRef.current.indexOf(el);
    if (position === -1) return 0;
    const lines = targetsRef.current.map((t) => Number(t.getAttribute("data-line")));
    return groupIndexAt(lines, position);
  }, []);
  const getTargetForElement = useCallback((el: Element | null) => {
    // 削除された行は今のファイルに無いので、コメントの対象にしない(親の行にもしない)
    if (!el || el.closest(DELETED_SELECTOR)) return null;
    const container = el.closest(CANDIDATE_SELECTOR);
    if (!container) return null;
    if (targetsRef.current.includes(container)) return container;
    const line = Number(container.getAttribute("data-line"));
    return targetsRef.current.find((t) => Number(t.getAttribute("data-line")) === line) ?? null;
  }, []);
  const setCursorToElement = useCallback(
    (el: Element) => {
      const idx = targetsRef.current.indexOf(el);
      if (idx !== -1) setCursor(idx);
    },
    [setCursor],
  );
  // 画面外へ飛ぶと"nearest"では端に張り付いて前後が見えないため、中央に寄せる
  const jumpToIndex = useCallback((index: number) => setCursor(index, "center"), [setCursor]);
  const getCursorIndex = useCallback(() => cursorIndexRef.current, []);
  const subscribeCursorIndex = useCallback((listener: () => void) => {
    const listeners = cursorListenersRef.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const api = useMemo<CursorLineApi>(
    () => ({
      targets,
      getCurrentTarget,
      getTargetByLine,
      getTargetByLineAndSentence,
      getSentenceIndex,
      getTargetForElement,
      setCursorToElement,
      jumpToIndex,
      getCursorIndex,
      subscribeCursorIndex,
    }),
    [
      targets,
      getCurrentTarget,
      getTargetByLine,
      getTargetByLineAndSentence,
      getSentenceIndex,
      getTargetForElement,
      setCursorToElement,
      jumpToIndex,
      getCursorIndex,
      subscribeCursorIndex,
    ],
  );

  return <CursorLineContext.Provider value={api}>{children}</CursorLineContext.Provider>;
}

export function useCursorLine(): CursorLineApi {
  const ctx = useContext(CursorLineContext);
  if (!ctx) {
    throw new Error("useCursorLine must be used within a CursorLineProvider");
  }
  return ctx;
}

/**
 * カーソルがtargetsの何番目にいるかを、移動に追従して返す。まだ決まっていなければ-1。
 * これを呼んだコンポーネントだけがカーソルの移動で再描画される。
 */
export function useCursorIndex(): number {
  const { getCursorIndex, subscribeCursorIndex } = useCursorLine();
  return useSyncExternalStore(subscribeCursorIndex, getCursorIndex);
}
