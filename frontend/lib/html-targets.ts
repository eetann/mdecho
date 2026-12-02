/**
 * HTMLを開いたときの、カーソルとコメントの位置決め。
 * サーバーがHTMLの全要素に付けた`data-mdecho-line`/`data-mdecho-line-end`を頼りにする
 * (src/html/annotate-lines.ts)。
 */

export const HTML_LINE_ATTR = "data-mdecho-line";
export const HTML_LINE_END_ATTR = "data-mdecho-line-end";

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
