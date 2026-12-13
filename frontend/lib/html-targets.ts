/**
 * HTMLを開いたときの、カーソルとコメントの位置決め。
 * サーバーがHTMLの全要素に付けた`data-mdecho-line`/`data-mdecho-line-end`を頼りにする
 * (src/html/annotate-lines.ts)。
 */

export const HTML_LINE_ATTR = "data-mdecho-line";
export const HTML_LINE_END_ATTR = "data-mdecho-line-end";
export const HTML_CONTENT_LINE_ATTR = "data-mdecho-content-line";

/**
 * 要素そのものにはカーソルを置かない要素。表やリストの全体ではなく、行や項目を選ばせたい。
 * thead/tbody/tfootも表のほぼ全体なので同じ扱いにする。
 */
export const UNFOCUSABLE_TAGS: ReadonlySet<string> = new Set([
  "table",
  "thead",
  "tbody",
  "tfoot",
  "ul",
  "ol",
  "menu",
]);

/** テキストの中の位置。segmentはテキストノードの番号、offsetはその中の文字位置 */
export interface TextPoint {
  segment: number;
  offset: number;
}

export interface TextLine {
  /** 0始まりの行番号 */
  index: number;
  start: TextPoint;
  end: TextPoint;
}

/**
 * テキストノードの並び(segments)を改行で行に分ける。空白だけの行は飛ばす。
 * 行の範囲は改行を含まない。テキストノードをまたぐ行は、startとendのsegmentが異なる。
 */
export function splitTextLines(segments: readonly string[]): TextLine[] {
  const lines: TextLine[] = [];
  let index = 0;
  let start: TextPoint | null = null;
  let end: TextPoint = { segment: 0, offset: 0 };
  const flush = () => {
    if (start) lines.push({ index, start, end });
    start = null;
  };
  segments.forEach((text, segment) => {
    for (let offset = 0; offset < text.length; offset++) {
      const char = text[offset] as string;
      if (char === "\n") {
        flush();
        index++;
        continue;
      }
      if (/\s/.test(char)) {
        // 行頭の空白は範囲に含めない(背景色が行の左端からはみ出て見えないように)
        continue;
      }
      start ??= { segment, offset };
      end = { segment, offset: offset + 1 };
    }
  });
  flush();
  return lines;
}

export interface LineItem<T> {
  line: number;
  item: T;
}

/**
 * 文書順に並んだ要素を、開始行ごとに1つへ絞って行の昇順に並べる。
 * 同じ行で始まる要素のうち、文書順で最初のもの(=いちばん外側)を選ぶ。
 * `<div><p>`のように1行に詰めて書かれていれば、jで1回進むと外側の`<div>`ごと選ばれる。
 */
export function pickLineTargets<T>(items: readonly LineItem<T>[]): LineItem<T>[] {
  const byLine = new Map<number, LineItem<T>>();
  for (const entry of items) {
    if (!Number.isFinite(entry.line) || byLine.has(entry.line)) continue;
    byLine.set(entry.line, entry);
  }
  return Array.from(byLine.values()).sort((a, b) => a.line - b.line);
}

/**
 * コメントをどのtargetの横に並べるか。lines(昇順)のうち、startLine以前で最も近いもの。
 * HTMLが書き換わってその行で始まる要素が無くなっても、近くに出し続けるため。
 * 1つも無ければ先頭、targetsが空なら-1。
 */
export function findAnchorIndex(lines: readonly number[], startLine: number): number {
  if (lines.length === 0) return -1;
  let found = 0;
  for (let index = 0; index < lines.length; index++) {
    if ((lines[index] as number) > startLine) break;
    found = index;
  }
  return found;
}

/**
 * コメントの縦位置を決める。基本は対象要素の上端に揃え、前のコメントと重なるなら下へずらす。
 * itemsは上から並べたい順(anchorTopの昇順)で渡すこと。
 */
export function stackTops(
  items: readonly { anchorTop: number; height: number }[],
  gap: number,
): number[] {
  const tops: number[] = [];
  let bottom = Number.NEGATIVE_INFINITY;
  for (const { anchorTop, height } of items) {
    const top = Math.max(anchorTop, bottom + gap);
    tops.push(top);
    bottom = top + height;
  }
  return tops;
}

/**
 * コメントの列を、iframeのスクロールに対してどれだけずらすか(列の中の座標で、見せ始める位置)。
 *
 * 基本はiframeのスクロール量と同じにして、コメントを対象要素の高さに揃える。
 * ただしHTMLの末尾近くの要素に付けたコメント(とそのエディタ)は、HTMLの下端より下へはみ出す。
 * iframeはそれ以上スクロールできないので、はみ出した分はスクロールの最後の区間で余分にずらし、
 * 一番下までスクロールしたときに列の最後まで見えるようにする。
 */
export function columnOffset({
  scrollY,
  maxScroll,
  columnHeight,
  contentBottom,
}: {
  scrollY: number;
  /** iframeがスクロールできる最大量 */
  maxScroll: number;
  /** 列の見えている高さ */
  columnHeight: number;
  /** 一番下のコメントの下端(列の中の座標) */
  contentBottom: number;
}): number {
  const overflow = Math.max(0, contentBottom - (maxScroll + columnHeight));
  const remaining = Math.max(0, maxScroll - scrollY);
  return scrollY + Math.max(0, overflow - remaining);
}
