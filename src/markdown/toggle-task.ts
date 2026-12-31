import type { Root } from "mdast";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";

// 本文の描画(render.ts)と同じ構文解析にして、画面にチェックボックスが出る行だけを対象にする。
const parser = unified().use(remarkParse).use(remarkFrontmatter).use(remarkGfm);

/** 項目の先頭(`-`や`1.`)から`[`の中の1文字まで。改行をまたぐ書き方は引用の`>`を挟みうる */
const TASK_MARKER_PATTERN = /^((?:[-*+]|\d{1,9}[.)])[ \t\r\n>]*\[)[ \t\r\nxX](?=\])/;

/**
 * `line`行目(1始まり)から始まるチェックリストの項目を、`checked`の状態にした原文を返す。
 * 書き換えるのは`[ ]`の中の1文字だけ。その行にチェックリストの項目が無ければundefined。
 */
export function toggleTaskMarker(
  source: string,
  line: number,
  checked: boolean,
): string | undefined {
  // パーサーは先頭のBOMを読み飛ばすので、位置もBOMを除いた文字列のものになる。
  const bom = source.startsWith("\uFEFF") ? 1 : 0;
  const body = source.slice(bom);
  let offset: number | undefined;
  visit(parser.parse(body) as Root, "listItem", (node) => {
    if (typeof node.checked !== "boolean" || node.position?.start.line !== line) return;
    offset = node.position.start.offset;
  });
  if (offset === undefined) return undefined;

  const start = bom + offset;
  const match = TASK_MARKER_PATTERN.exec(source.slice(start));
  if (!match?.[1]) return undefined;
  const at = start + match[1].length;
  return `${source.slice(0, at)}${checked ? "x" : " "}${source.slice(at + 1)}`;
}
