/**
 * `--git`のbaseから削除された行を、本文の元の位置に差し込む。本文は生HTMLなので、DOMを直接足す。
 *
 * 差し込む要素にはdata-lineを付けない。行番号ガターやカーソル、コメントの対象は
 * data-lineを持つ要素だけなので、今のファイルの行番号はずれない。
 */

import type { DeletedBlock } from "./types.ts";

const DELETED_CLASS = "mdecho-deleted";
export const DELETED_SELECTOR = `.${DELETED_CLASS}`;

/** 中の行と行の間に差し込める要素 */
const CONTAINER_SELECTOR = "ul,ol,li,blockquote,table,pre,.mdecho-frontmatter";

function startOf(el: Element): number {
  return Number(el.getAttribute("data-line"));
}

function endOf(el: Element): number {
  return Number(el.getAttribute("data-line-end") ?? startOf(el));
}

/** containerの直下にある、行番号を持つ要素。行番号の無い包み(tbodyや節の中身など)は透かして見る */
function lineChildren(container: Element): Element[] {
  return Array.from(container.children).flatMap((child) => {
    // 脚注は文末にまとめられていて、行の順に並んでいない
    if (child.matches(`[data-footnotes],${DELETED_SELECTOR}`)) return [];
    return child.hasAttribute("data-line") ? [child] : lineChildren(child);
  });
}

/** 前後の空行は、帯が縦に伸びるだけなので落とす */
function trimBlankLines(lines: readonly string[]): string[] {
  const first = lines.findIndex((line) => line.trim() !== "");
  const last = lines.findLastIndex((line) => line.trim() !== "");
  return lines.slice(first, last + 1);
}

function createText(tagName: "div" | "span", block: DeletedBlock): HTMLElement {
  const el = document.createElement(tagName);
  el.className = "mdecho-deleted-text";
  el.textContent = trimBlankLines(block.lines).join("\n");
  el.title = "gitの差分で削除された行";
  return el;
}

/** 差し込む先の親に合わせた要素を作る。リストや表の中には、divを直接置けない */
function createBlock(parent: Element, block: DeletedBlock): HTMLElement {
  let el: HTMLElement;
  if (parent.matches("ul,ol")) {
    el = document.createElement("li");
    el.append(createText("div", block));
  } else if (parent.matches("table,thead,tbody")) {
    el = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = parent.closest("table")?.querySelector("tr")?.children.length ?? 1;
    cell.append(createText("div", block));
    el.append(cell);
  } else if (parent.closest("p,pre,h1,h2,h3,h4,h5,h6,.mdecho-sentence")) {
    el = createText("span", block);
  } else {
    el = createText("div", block);
  }
  el.classList.add(DELETED_CLASS);
  return el;
}

/**
 * 段落や項目の途中の行は、改行(`<br>`)を数えて位置を決める。
 * 数えられないとき(単一改行を改行にしない設定など)は、要素の手前に置く。
 */
function insertInline(el: Element, block: DeletedBlock): void {
  const sentences = Array.from(el.querySelectorAll(":scope > .mdecho-sentence"));
  const next = sentences.find((sentence) => startOf(sentence) === block.line);
  if (next) {
    next.before(createBlock(el, block));
    return;
  }
  const holder = sentences.find((s) => startOf(s) < block.line && block.line <= endOf(s)) ?? el;
  const breaks = Array.from(holder.querySelectorAll("br")).filter(
    (br) => br.closest("p,li,.mdecho-sentence") === holder,
  );
  const br = breaks[block.line - startOf(holder) - 1];
  if (br) {
    br.after(createBlock(br.parentElement ?? el, block));
  } else {
    el.before(createBlock(el.parentElement ?? el, block));
  }
}

function insertInto(container: Element, block: DeletedBlock): void {
  const children = lineChildren(container);
  const index = children.findIndex((child) => startOf(child) >= block.line);
  const next = index === -1 ? undefined : children[index];
  const prev = index === -1 ? children.at(-1) : children[index - 1];

  if (prev && endOf(prev) >= block.line) {
    if (prev.matches(CONTAINER_SELECTOR)) {
      const inner = prev.matches("pre") ? (prev.querySelector(":scope > code") ?? prev) : prev;
      // 子を持たない項目(続きの行がある`li`など)は、中の文章として扱う
      if (inner.tagName === "LI" && !lineChildren(inner).some((c) => endOf(c) >= block.line)) {
        insertInline(inner, block);
      } else {
        insertInto(inner, block);
      }
    } else {
      insertInline(prev, block);
    }
    return;
  }

  if (next) {
    // 次の節の見出しの手前は、前の節の末尾。一緒に畳めるように節の中へ置く
    const body = next.previousElementSibling;
    if (next.matches("h1,h2") && body?.matches(".mdecho-section-body")) {
      body.append(createBlock(body, block));
    } else {
      next.before(createBlock(next.parentElement ?? container, block));
    }
    return;
  }

  // 末尾。脚注があればその手前に置く
  const footnotes = container.querySelector(":scope > [data-footnotes]");
  const el = createBlock(container, block);
  if (footnotes) footnotes.before(el);
  else container.append(el);
}

/** 削除された行を本文に差し込む。何度呼んでも差し込むのは1回だけ */
export function setupDeletedLines(root: Element, deletions: readonly DeletedBlock[]): void {
  if (root.querySelector(DELETED_SELECTOR)) return;
  for (const block of deletions) insertInto(root, block);
}
