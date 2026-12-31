import rehypeShikiFromHighlighter from "@shikijs/rehype/core";
import type { Element, Root } from "hast";
import { bundledLanguages, getSingletonHighlighter, guessEmbeddedLanguages } from "shiki";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";

type Options = Parameters<typeof rehypeShikiFromHighlighter>[1] & {
  themes: { light: string; dark: string };
};

/** コードブロックの言語と、その中に埋め込まれている言語 */
function languagesOf(pre: Element): string[] {
  const code = pre.children[0];
  if (code?.type !== "element" || code.tagName !== "code") return [];
  const className = code.properties.className;
  if (!Array.isArray(className)) return [];
  const lang = className
    .map(String)
    .find((name) => name.startsWith("language-"))
    ?.slice("language-".length);
  if (lang === undefined) return [];

  const source = code.children.map((child) => (child.type === "text" ? child.value : "")).join("");
  const embedded = guessEmbeddedLanguages(source, lang);
  // Markdownのフロントマターはguessの対象外なので、ここで足す。
  if (["md", "markdown", "mdx", "mdc"].includes(lang) && source.startsWith("---\n")) {
    embedded.push("yaml");
  }
  return [lang, ...embedded];
}

/**
 * shikiでコードブロックに色を付ける。言語の定義は、本文に出てきたものだけを読み込む。
 * `@shikijs/rehype`の既定は最初の変換で全言語を読み込むため、
 * コードブロックが無くても最初のページを返すまでに数秒かかる。
 */
export const rehypeShiki: Plugin<[Options], Root> = function (options) {
  return async (tree) => {
    const langs = new Set<string>();
    visit(tree, "element", (node) => {
      if (node.tagName !== "pre") return;
      for (const lang of languagesOf(node)) {
        if (Object.hasOwn(bundledLanguages, lang)) langs.add(lang);
      }
    });
    const highlighter = await getSingletonHighlighter({
      themes: Object.values(options.themes).filter((theme) => theme !== undefined),
      langs: [...langs],
    });
    // 読み込んでいない言語(shikiに無いもの)は、fallbackLanguageで出る。
    const transform = rehypeShikiFromHighlighter.call(this, highlighter, options);
    await transform.call(this, tree, undefined as never, () => undefined);
  };
};
