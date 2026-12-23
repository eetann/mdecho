import { useLayoutEffect, useMemo, useRef } from "react";
import { findCursorHeadingIndex, scrollTopToReveal } from "../lib/scroll-spy.ts";
import { buildToc, headingLevelOf } from "../lib/toc.ts";
import { useCursorIndex, useCursorLine } from "../hooks/useCursorLine.tsx";
import { useScrollSpy } from "../hooks/useScrollSpy.ts";

/** 見出しの一覧。サイドバーの中に置く。見出しが無ければ出さない */
export function TableOfContents({
  onSelect,
}: {
  /** 見出しへ飛んだとき。重ねて開いたサイドバーが本文を覆っていれば、これで閉じる */
  onSelect: () => void;
}) {
  const { targets, getTargetByLine, setCursorToElement } = useCursorLine();
  const navRef = useRef<HTMLElement | null>(null);
  const activeItemRef = useRef<HTMLAnchorElement | null>(null);

  // 見出しの要素そのものを先に絞ってからエントリに変換するので、headings[i]とentries[i]は
  // 同じ見出しを指す。スクロールスパイは位置の計測に要素側を、カーソルの判定はtargetsの
  // 中での並び(positions)を使う。
  const { headings, headingPositions } = useMemo(() => {
    const headings: Element[] = [];
    const headingPositions: number[] = [];
    targets.forEach((target, index) => {
      if (headingLevelOf(target.tagName) === null) return;
      headings.push(target);
      headingPositions.push(index);
    });
    return { headings, headingPositions };
  }, [targets]);

  const entries = useMemo(
    () =>
      buildToc(
        headings.map((heading) => ({
          tagName: heading.tagName,
          line: Number(heading.getAttribute("data-line")),
          text: heading.textContent?.trim() ?? "",
          id: heading.id,
        })),
      ),
    [headings],
  );

  // 「今見ている節」と「カーソルのいる節」は普段は一致するが、マウスでスクロールだけすると
  // 離れる。離れているあいだにカーソルを見失わないよう、別々の印として両方出す。
  const activeIndex = useScrollSpy(headings);
  const cursorIndex = useCursorIndex();
  const cursorHeadingIndex = findCursorHeadingIndex(headingPositions, cursorIndex);

  // 見出しが多いと目次自体がスクロールするため、今見ている節が枠の外へ出たら追いかける。
  // 目次の中だけを動かすのは、scrollIntoViewだと本文側のスクロールまで巻き込みうるため。
  useLayoutEffect(() => {
    const nav = navRef.current;
    const item = activeItemRef.current;
    if (!nav || !item) return;
    nav.scrollTop = scrollTopToReveal({
      itemTop: item.offsetTop,
      itemHeight: item.offsetHeight,
      scrollTop: nav.scrollTop,
      viewHeight: nav.clientHeight,
    });
  }, [activeIndex]);

  if (entries.length === 0) return null;

  function handleClick(line: number) {
    const target = getTargetByLine(line);
    if (!target) return;
    setCursorToElement(target);
    onSelect();
  }

  return (
    <nav
      ref={navRef}
      // 項目の位置(offsetTop)をこの枠から測るため、relativeにしておく
      className="mdecho-toc relative min-h-0 flex-1 overflow-y-auto py-3"
      aria-label="目次"
    >
      {entries.map((entry, index) => {
        const isActive = index === activeIndex;
        const hasCursor = index === cursorHeadingIndex;
        return (
          // 見出しへのリンクにしておくと、スクロールとURLの書き換えをブラウザに任せられる。
          // 目次から開いた位置をそのまま共有でき、「戻る」で元の位置にも戻れる。
          <a
            key={entry.line}
            ref={isActive ? activeItemRef : null}
            href={entry.id === "" ? undefined : `#${encodeURIComponent(entry.id)}`}
            // 目次の中での現在地。ページ内の位置を指すのでpageではなくlocationを使う。
            aria-current={isActive ? "location" : undefined}
            // 今見ている節は左の罫線と太字、カーソルのいる節は本文のカーソル行と同じ
            // 薄い青の下地で示す。印の意味が本文側と揃うので、離れていても対応が分かる。
            className={`mdecho-toc-item block w-full cursor-pointer truncate border-l-3 py-1 pr-3 text-left text-[13px] transition-colors ${
              isActive
                ? "border-primary bg-(--mdecho-selection) font-semibold text-base-content"
                : "border-transparent text-base-content/80 hover:bg-base-300/50 hover:text-base-content"
            } ${hasCursor ? "mdecho-toc-item-cursor" : ""}`}
            // 左の余白を全項目に共通で足したうえで、見出しの階層を字下げで示す。
            style={{ paddingLeft: `calc(0.625rem + ${(entry.level - 1) * 0.9}em)` }}
            onClick={() => handleClick(entry.line)}
          >
            {entry.text}
          </a>
        );
      })}
    </nav>
  );
}
