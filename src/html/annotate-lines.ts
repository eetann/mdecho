import { type DefaultTreeAdapterMap, parse } from "parse5";

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];

export const LINE_ATTR = "data-mdecho-line";
export const LINE_END_ATTR = "data-mdecho-line-end";
/** `<pre>`の中身(最初の文字)が元ファイルの何行目から始まるか。preを行ごとにフォーカスするために使う */
export const CONTENT_LINE_ATTR = "data-mdecho-content-line";

/** 行番号を付けても意味の無い、画面に出ない要素 */
const SKIP_TAGS = new Set([
  "html",
  "head",
  "body",
  "meta",
  "link",
  "script",
  "style",
  "title",
  "base",
  "noscript",
  "template",
]);

function isElement(node: Node): node is Element {
  return "tagName" in node;
}

function childrenOf(node: Node): Node[] {
  if (isElement(node) && node.tagName === "template") {
    return [];
  }
  return "childNodes" in node ? node.childNodes : [];
}

/**
 * HTMLの開始タグに、元ファイルでの開始行と終了行を`data-mdecho-line`/`data-mdecho-line-end`として差し込む。
 *
 * hastへ変換して書き出し直すと、属性の引用符や実体参照の書き方まで元と変わってしまう。
 * レンダリングはHTML自身に任せたいので、parse5のソース位置を頼りに元の文字列へ属性を足すだけにする。
 * パーサーが補った要素(省略された`<tbody>`など)は元の文字列に無いので、位置が無く付かない。
 */
export function annotateHtmlLines(source: string): string {
  const document = parse(source, { sourceCodeLocationInfo: true });
  const inserts: { offset: number; text: string }[] = [];

  const visit = (node: Node) => {
    if (isElement(node) && !SKIP_TAGS.has(node.tagName)) {
      const location = node.sourceCodeLocation;
      const startTag = location?.startTag;
      if (location && startTag) {
        // 閉じタグを省略した要素は、パーサーが閉じた位置(次の要素の手前)までとする
        const endLine = location.endTag?.endLine ?? location.endLine ?? startTag.endLine;
        let text = ` ${LINE_ATTR}="${startTag.startLine}" ${LINE_END_ATTR}="${endLine}"`;
        if (node.tagName === "pre") {
          // `<pre>`の直後の改行1つはパーサーが捨てるので、中身はその次の行から始まる
          const next = source.slice(startTag.endOffset, startTag.endOffset + 2);
          const skipped = next.startsWith("\n") || next === "\r\n";
          text += ` ${CONTENT_LINE_ATTR}="${startTag.endLine + (skipped ? 1 : 0)}"`;
        }
        // `<div`の直後に足す。タグ名の大文字小文字は元のまま残すため、長さだけを使う
        inserts.push({ offset: startTag.startOffset + 1 + node.tagName.length, text });
      }
    }
    for (const child of childrenOf(node)) visit(child);
  };
  visit(document);

  inserts.sort((a, b) => a.offset - b.offset);
  let result = "";
  let cursor = 0;
  for (const { offset, text } of inserts) {
    result += source.slice(cursor, offset) + text;
    cursor = offset;
  }
  return result + source.slice(cursor);
}

/** `<title>`の中身。無いか空ならundefined */
export function extractHtmlTitle(source: string): string | undefined {
  const document = parse(source);
  let title: string | undefined;
  const visit = (node: Node): boolean => {
    if (isElement(node) && node.tagName === "title") {
      title = node.childNodes
        .map((child) => ("value" in child ? child.value : ""))
        .join("")
        .trim();
      return true;
    }
    return childrenOf(node).some(visit);
  };
  visit(document);
  return title === "" ? undefined : title;
}
