import { describe, expect, test } from "bun:test";
import { getSingletonHighlighter } from "shiki";
import { renderCommentMarkdown, renderMarkdown } from "../render.ts";

/** 色が付いたトークンとして、その文字列だけのspanがあるか */
function hasToken(html: string, token: string): boolean {
  return new RegExp(`<span style="--shiki-light:[^"]*">\\s*${token}</span>`).test(html);
}

describe("rehypeShiki", () => {
  test("本文に出てきた言語だけを読み込んで色を付ける", async () => {
    const html = await renderMarkdown("```ts\nconst a = 1;\n```\n");
    expect(hasToken(html, "const")).toBe(true);

    const loaded = (await getSingletonHighlighter()).getLoadedLanguages();
    expect(loaded).toContain("ts");
    expect(loaded).not.toContain("cobol");
  });

  test("Markdownのコードブロックの中のコードとフロントマターにも色を付ける", async () => {
    const html = await renderMarkdown(
      "````md\n---\ntitle: a\n---\n\n```python\nimport os\n```\n````\n",
    );
    expect(hasToken(html, "import")).toBe(true);
    expect(hasToken(html, "title")).toBe(true);
  });

  test("shikiに無い言語はそのまま出す", async () => {
    const html = await renderMarkdown("```no-such-lang\nhello\n```\n");
    expect(html).toContain("<span>hello</span>");
  });

  test("コメントのコードブロックにも色を付ける", async () => {
    const html = await renderCommentMarkdown("```rust\nlet a = 1;\n```\n");
    expect(hasToken(html, "let")).toBe(true);
  });
});
