/**
 * コードブロックの折り返しと高さ制限。本文は生HTMLなので、preのclassを直接切り替える。
 *
 * 長いブロックは下を切って隠すだけにして、pre自体は縦にスクロールさせない。
 * 行番号ガターがpreの外にあり、中だけが動くと行番号と合わなくなるため。
 */

import { loadCodeFlags, saveCodeFlag } from "./code-block-store.ts";

/** 折り返しや高さ制限が変わったときにdocumentへ配るイベント */
export const CODE_EVENT = "mdecho:code";

const INDEX_ATTR = "data-mdecho-code";
export const WRAPPED_CLASS = "mdecho-code-wrapped";
export const CLIPPED_CLASS = "mdecho-code-clipped";

/** 高さの上限(rem)。styles.cssの.mdecho-code-clippedのmax-heightと揃える */
const LIMIT_REM = 32;
/** 上限を少し超えるだけのブロックは、数行を隠すより全部見せる */
const SLACK_REM = 6;

function codeIndex(pre: Element): number {
  return Number(pre.getAttribute(INDEX_ATTR));
}

/** 全体の高さが上限を超えるか。畳んだ節の中などで高さが測れなければnull */
export function isLongCodeBlock(pre: HTMLElement): boolean | null {
  if (pre.scrollHeight === 0) return null;
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return pre.scrollHeight > (LIMIT_REM + SLACK_REM) * rem;
}

/** 覚えている状態と今の中身の高さに、高さ制限を合わせる */
export function updateClip(pre: HTMLElement, relPath: string): void {
  const long = isLongCodeBlock(pre);
  if (long === null) return;
  const clipped = long && !loadCodeFlags(relPath, "expanded").has(codeIndex(pre));
  if (clipped === pre.classList.contains(CLIPPED_CLASS)) return;
  pre.classList.toggle(CLIPPED_CLASS, clipped);
  document.dispatchEvent(new CustomEvent(CODE_EVENT));
}

/** 本文のコードブロックに、覚えていた折り返しと高さ制限を当てる。何度呼んでもよい */
export function setupCodeBlocks(root: Element, relPath: string): HTMLElement[] {
  const wrapped = loadCodeFlags(relPath, "wrap");
  // コメント本文の中のコードブロックは対象外(スロットのDOMはReact側が管理する)
  const blocks = Array.from(root.querySelectorAll<HTMLElement>("pre.shiki")).filter(
    (pre) => !pre.closest(".mdecho-comment-view-body"),
  );
  blocks.forEach((pre, index) => {
    pre.setAttribute(INDEX_ATTR, String(index));
    pre.classList.toggle(WRAPPED_CLASS, wrapped.has(index));
    updateClip(pre, relPath);
  });
  return blocks;
}

export function setWrapped(pre: HTMLElement, relPath: string, wrapped: boolean): void {
  saveCodeFlag(relPath, "wrap", codeIndex(pre), wrapped);
  pre.classList.toggle(WRAPPED_CLASS, wrapped);
  updateClip(pre, relPath);
  // 高さが変わらなくても行の位置は動くので、必ず知らせる
  document.dispatchEvent(new CustomEvent(CODE_EVENT));
}

export function setExpanded(pre: HTMLElement, relPath: string, expanded: boolean): void {
  saveCodeFlag(relPath, "expanded", codeIndex(pre), expanded);
  updateClip(pre, relPath);
}

/** 高さ制限で切られた部分にあって、画面に出ていないか */
export function isClippedAway(el: Element): boolean {
  const pre = el.closest(`pre.${CLIPPED_CLASS}`);
  if (!pre || pre === el) return false;
  // 下端で少し欠けるだけの行は読めるので、行番号を出しておく
  const readable = (Number.parseFloat(getComputedStyle(pre).lineHeight) || 0) / 2;
  return el.getBoundingClientRect().bottom > pre.getBoundingClientRect().bottom + readable;
}

/** elがコードブロックの隠れた部分にあれば全体を開く。移動する前に呼ぶ */
export function revealClipped(el: Element, relPath: string): void {
  const pre = el.closest<HTMLElement>(`pre[${INDEX_ATTR}]`);
  if (!pre) return;
  // 節を開いた直後は、まだ高さ制限が当たっていないことがある
  updateClip(pre, relPath);
  if (isClippedAway(el)) setExpanded(pre, relPath, true);
}
