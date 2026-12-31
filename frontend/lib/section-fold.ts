/**
 * h2の節の折りたたみ。本文は生HTMLなので、DOMを直接組み替える。
 *
 * 見出しの後ろから次のh1/h2の手前までを1つのdivで包み、そのhidden属性で開閉する。
 * 後から差し込まれるコメントスロットも、節の中の行に付くものは包みの中に入るので一緒に隠れる。
 */

import { loadFolded, saveFolded } from "./fold-store.ts";

/** 開閉が変わったときにdocumentへ配るイベント。ボタンや目次が表示を合わせ直すのに使う */
export const FOLD_EVENT = "mdecho:fold";

const BODY_CLASS = "mdecho-section-body";
const KEY_ATTR = "data-mdecho-section";
const HOST_CLASS = "mdecho-section-toggle-host";

export interface Section {
  key: string;
  heading: HTMLElement;
  body: HTMLElement;
  /** 開閉ボタンをportalでマウントするための、見出しの中の空のspan */
  toggleHost: HTMLElement;
}

function isSectionEnd(el: Element): boolean {
  // 脚注はGFMが文末にまとめて足すもので、直前の節の中身ではない
  return el.tagName === "H1" || el.tagName === "H2" || el.hasAttribute("data-footnotes");
}

export function listSections(root: Element): Section[] {
  const sections: Section[] = [];
  for (const body of root.querySelectorAll<HTMLElement>(`:scope > .${BODY_CLASS}`)) {
    const key = body.getAttribute(KEY_ATTR) ?? "";
    const heading = root.querySelector<HTMLElement>(
      `:scope > h2[${KEY_ATTR}="${CSS.escape(key)}"]`,
    );
    const toggleHost = heading?.querySelector<HTMLElement>(`:scope > .${HOST_CLASS}`);
    if (heading && toggleHost) sections.push({ key, heading, body, toggleHost });
  }
  return sections;
}

/** 本文のh2の節を包み、覚えていた開閉の状態を当てる。何度呼んでも包むのは1回だけ */
export function setupSections(root: Element, relPath: string): void {
  if (root.querySelector(`:scope > .${BODY_CLASS}`)) return;
  const folded = loadFolded(relPath);
  for (const heading of root.querySelectorAll<HTMLElement>(":scope > h2")) {
    const content: ChildNode[] = [];
    let hasElement = false;
    let node = heading.nextSibling;
    while (node && !(node instanceof Element && isSectionEnd(node))) {
      content.push(node);
      hasElement ||= node instanceof Element;
      node = node.nextSibling;
    }
    // 中身の無い節は、畳むものが無いのでボタンも出さない
    if (!hasElement) continue;

    // 見出しを書き換えない限り同じになるidで覚える。行番号は上の方を書き足すとずれる
    const key = heading.id || `line-${heading.getAttribute("data-line")}`;
    const body = document.createElement("div");
    body.className = BODY_CLASS;
    body.setAttribute(KEY_ATTR, key);
    body.hidden = folded.has(key);
    heading.setAttribute(KEY_ATTR, key);
    const toggleHost = document.createElement("span");
    toggleHost.className = HOST_CLASS;
    heading.append(toggleHost);
    heading.after(body);
    body.append(...content);
  }
}

/** 畳んだ節の中にあって、画面に出ていないか */
export function isFoldedAway(el: Element): boolean {
  return el.closest(`.${BODY_CLASS}[hidden]`) !== null;
}

/** 畳んだ節の中の要素なら、代わりに見えている見出しを返す */
export function visibleStandIn(el: Element): Element {
  // 見出しへのコメントの吹き出しは、見出しと包みの間に入るので、直前の兄弟とは限らない
  let found = el.closest(`.${BODY_CLASS}[hidden]`)?.previousElementSibling ?? null;
  while (found && !found.matches(`h2[${KEY_ATTR}]`)) found = found.previousElementSibling;
  return found ?? el;
}

export function setFolded(section: Section, relPath: string, folded: boolean): void {
  section.body.hidden = folded;
  const stored = loadFolded(relPath);
  if (folded) stored.add(section.key);
  else stored.delete(section.key);
  saveFolded(relPath, stored);
  document.dispatchEvent(new CustomEvent(FOLD_EVENT));
}

/** elが畳んだ節の中にあれば開く。移動する前に呼ぶ */
export function revealElement(root: Element, relPath: string, el: Element): void {
  if (!isFoldedAway(el)) return;
  const section = listSections(root).find(({ body }) => body.contains(el));
  if (section) setFolded(section, relPath, false);
}
