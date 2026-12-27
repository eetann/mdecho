import { describe, expect, test } from "bun:test";
import { extractTitle, renderCommentMarkdown, renderMarkdown } from "./render.ts";

describe("renderMarkdown - line breaks", () => {
  test("単一改行(Enter1回)がそのまま<br>になる", async () => {
    const html = await renderMarkdown("1行目\n2行目");
    expect(html).toContain("<br");
    expect(html.match(/<p/g)?.length).toBe(1);
  });

  test("空行による段落分割は引き続き機能する", async () => {
    const html = await renderMarkdown("段落1\n\n段落2");
    expect(html.match(/<p/g)?.length).toBe(2);
    expect(html).not.toContain("<br");
  });

  test("行末スペース2個による従来のhard breakも引き続き機能する", async () => {
    const html = await renderMarkdown("1行目  \n2行目");
    expect(html).toContain("<br");
    expect(html.match(/<p/g)?.length).toBe(1);
  });

  test("コードブロック内の改行は<br>化されない", async () => {
    const source = "```\nline1\nline2\n```";
    const html = await renderMarkdown(source);
    expect(html).not.toContain("<br");
    expect(html).toContain("line1");
    expect(html).toContain("line2");
  });

  test("GFMテーブルが壊れない", async () => {
    const source = "| a | b |\n| --- | --- |\n| 1 | 2 |";
    const html = await renderMarkdown(source);
    expect(html).toContain("<table");
    expect(html).toContain("<td");
  });

  test("リスト内の改行がbrになっても<li>構造は壊れない", async () => {
    const source = "- 項目1\n  続き\n- 項目2";
    const html = await renderMarkdown(source);
    expect(html.match(/<li/g)?.length).toBe(2);
    expect(html).toContain("<br");
  });

  test("段落のdata-line/data-line-endは改行挿入の影響を受けない", async () => {
    const html = await renderMarkdown("1行目\n2行目\n\n次の段落");
    expect(html).toContain('data-line="1"');
    expect(html).toContain('data-line-end="2"');
  });
});

describe("renderMarkdown - sentence split", () => {
  test("デフォルトで句点ごとに.mdecho-sentenceへ分割される", async () => {
    const html = await renderMarkdown("AAA。BBB。CCC。DDD。");
    expect(html.match(/class="mdecho-sentence"/g)?.length).toBe(4);
    expect(html).toContain('<p data-line="1" data-line-end="1">');
    expect(html.match(/data-line="1"/g)?.length).toBe(5); // p + 4 spans
  });

  test("splitSentences:falseを指定すると分割されない", async () => {
    const html = await renderMarkdown("AAA。BBB。CCC。DDD。", { splitSentences: false });
    expect(html).not.toContain("mdecho-sentence");
    expect(html).toContain("AAA。BBB。CCC。DDD。");
  });

  test("句点の直後が閉じ括弧なら、その句点では分割しない", async () => {
    const html = await renderMarkdown("「保存しました。」と表示される。次の文。(補足です。)続き。");
    expect(html.match(/class="mdecho-sentence"/g)?.length).toBe(3);
    expect(html).toContain(">「保存しました。」と表示される。</span>");
    expect(html).toContain(">(補足です。)続き。</span>");
  });

  test("句点が1つだけの単文段落は分割されない", async () => {
    const html = await renderMarkdown("Hello world。");
    expect(html).not.toContain("mdecho-sentence");
  });

  test("句点が皆無の段落は分割されない", async () => {
    const html = await renderMarkdown("句点なしの文章");
    expect(html).not.toContain("mdecho-sentence");
  });

  test("見出しは分割対象外", async () => {
    const html = await renderMarkdown("# 見出し。テスト。");
    expect(html).not.toContain("mdecho-sentence");
    expect(html).toContain("見出し。テスト。");
  });

  test("テーブルセルは分割対象外", async () => {
    const html = await renderMarkdown("| a |\n| --- |\n| AAA。BBB。 |");
    expect(html).not.toContain("mdecho-sentence");
    expect(html).toContain("AAA。BBB。");
  });

  test("コードブロック内の句点は分割されない", async () => {
    const html = await renderMarkdown("```\nAAA。BBB。\n```");
    expect(html).not.toContain("mdecho-sentence");
  });

  test("インラインコード内の句点は分割されず、周囲の文は分割される", async () => {
    const html = await renderMarkdown("前置き。`code。inline。` 続き。");
    const sentenceCount = html.match(/class="mdecho-sentence"/g)?.length ?? 0;
    expect(sentenceCount).toBe(2);
    expect(html).toContain("<code");
    expect(html).toContain("code。inline。");
  });

  test("リスト項目内でも分割される", async () => {
    const html = await renderMarkdown("- 項目1。項目2。\n- 項目3");
    expect(html.match(/class="mdecho-sentence"/g)?.length).toBe(2);
    expect(html.match(/<li/g)?.length).toBe(2);
  });

  test("blockquote内でも分割される", async () => {
    const html = await renderMarkdown("> 引用A。引用B。");
    expect(html.match(/class="mdecho-sentence"/g)?.length).toBe(2);
    expect(html).toContain("<blockquote");
  });

  test("remark-breaksをまたぐ文はdata-lineとdata-line-endが異なる値になる", async () => {
    const html = await renderMarkdown("AAA。まだ続く\n続き終わり。BBB。");
    expect(html).toContain('data-line="1" data-line-end="2"');
    expect(html).toContain("<br");
  });

  test("句点直後の単一改行は次の文の先頭から取り除かれ、<br>にならない", async () => {
    const html = await renderMarkdown("AはBです。\nそしてBがCなのです。");
    expect(html).not.toContain("<br");
    expect(html).toContain(
      '<span class="mdecho-sentence" data-line="1" data-line-end="1">AはBです。</span>',
    );
    expect(html).toContain(
      '<span class="mdecho-sentence" data-line="2" data-line-end="2">そしてBがCなのです。</span>',
    );
  });

  test("句点直後のhard break(行末スペース2個)も次の文の先頭から取り除かれる", async () => {
    const html = await renderMarkdown("AはBです。  \nそしてBがCなのです。");
    expect(html).not.toContain("<br");
    expect(html).toContain(
      '<span class="mdecho-sentence" data-line="2" data-line-end="2">そしてBがCなのです。</span>',
    );
  });

  test("singleNewline:falseなら単一改行が<br>にならない", async () => {
    const html = await renderMarkdown("1行目\n2行目", { singleNewline: false });

    expect(html).not.toContain("<br>");
    expect(html).toContain("1行目");
    expect(html).toContain("2行目");
  });

  test("singleNewline:falseでも句点分割は効く", async () => {
    const html = await renderMarkdown("AはBです。そしてBがCなのです。", {
      singleNewline: false,
    });

    expect(html).toContain('<span class="mdecho-sentence"');
    expect(html.match(/mdecho-sentence/g)).toHaveLength(2);
  });

  test("両方falseなら単一改行はMarkdown本来どおり1段落へつながる", async () => {
    const html = await renderMarkdown("AはBです。\nそしてBがCなのです。", {
      splitSentences: false,
      singleNewline: false,
    });

    expect(html).not.toContain("<br>");
    expect(html).not.toContain("mdecho-sentence");
  });

  test("renderCommentMarkdownは文分割の影響を受けない", async () => {
    const html = await renderCommentMarkdown("AAA。BBB。CCC。");
    expect(html).not.toContain("mdecho-sentence");
  });
});

describe("renderMarkdown - mermaid", () => {
  test("本文のmermaidコードブロックはMermaid描画用コンテナになる", async () => {
    const html = await renderMarkdown("```mermaid\ngraph TD\n  A --> B\n```");
    expect(html).toContain('class="mdecho-mermaid"');
    expect(html).toContain('data-line="1"');
    expect(html).toContain('data-line-end="4"');
    expect(html).toContain("graph TD");
    expect(html).not.toContain("language-mermaid");
  });

  test("通常のコードブロックは従来どおりコード表示になる", async () => {
    const html = await renderMarkdown("```ts\nconst x = 1;\n```");
    expect(html).not.toContain("mdecho-mermaid");
    expect(html).toContain("<pre");
    expect(html).toContain("const");
  });

  test("コメント本文のmermaidコードブロックはMermaid描画用コンテナにならない", async () => {
    const html = await renderCommentMarkdown("```mermaid\ngraph TD\n  A --> B\n```");
    expect(html).not.toContain("mdecho-mermaid");
    expect(html).toContain("<pre");
  });
});

describe("extractTitle", () => {
  test("先頭のh1見出しをタイトルとして抽出する", () => {
    expect(extractTitle("# 見出し\n\n本文")).toBe("見出し");
  });

  test("h1がインライン要素を含む場合はテキストのみを抽出する", () => {
    expect(extractTitle("# **太字**と`コード`のタイトル")).toBe("太字とコードのタイトル");
  });

  test("h1が無ければundefinedを返す", () => {
    expect(extractTitle("## 見出し2\n\n本文")).toBeUndefined();
    expect(extractTitle("本文のみ")).toBeUndefined();
  });

  test("h1が本文の途中にある場合でも最初のh1を抽出する", () => {
    expect(extractTitle("本文\n\n# 見出し")).toBe("見出し");
  });
});

describe("renderCommentMarkdown - line breaks", () => {
  test("コメント本文でも単一改行が<br>になる", async () => {
    const html = await renderCommentMarkdown("1行目\n2行目");
    expect(html).toContain("<br");
  });

  test("コメント本文にはdata-line属性が付与されない(既存仕様の維持)", async () => {
    const html = await renderCommentMarkdown("1行目\n2行目");
    expect(html).not.toContain("data-line");
  });
});

describe("renderMarkdown - links", () => {
  test("httpsリンクは新しいタブで開くようtarget/relが付く", async () => {
    const html = await renderMarkdown("[example](https://example.com)");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  test("httpリンクも同様に扱う", async () => {
    const html = await renderMarkdown("[example](http://example.com)");
    expect(html).toContain('target="_blank"');
  });

  test("自動リンク(<https://...>)にもtargetが付く", async () => {
    const html = await renderMarkdown("<https://example.com>");
    expect(html).toContain('target="_blank"');
  });

  test("./foo.mdのような相対リンクにはtargetを付けない(同じタブでmdechoが開くため)", async () => {
    const html = await renderMarkdown("[doc](./foo.md)");
    expect(html).toContain('href="./foo.md"');
    expect(html).not.toContain("target=");
    expect(html).not.toContain("rel=");
  });

  test("ページ内リンク(#見出し)も変更しない", async () => {
    const html = await renderMarkdown("[jump](#heading)");
    expect(html).toContain('href="#heading"');
    expect(html).not.toContain("target=");
  });

  test("mailto:リンクも変更しない", async () => {
    const html = await renderMarkdown("[mail](mailto:foo@example.com)");
    expect(html).not.toContain("target=");
  });

  test("splitSentences:falseでも同じくtargetが付く", async () => {
    const html = await renderMarkdown("[example](https://example.com)", { splitSentences: false });
    expect(html).toContain('target="_blank"');
  });

  test("コメント本文のhttpsリンクも新しいタブで開く", async () => {
    const html = await renderCommentMarkdown("[example](https://example.com)");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
});

describe("renderMarkdown - 自動リンクの終端", () => {
  function links(html: string): string[] {
    return Array.from(html.matchAll(/<a [^>]*>(.*?)<\/a>/g), (match) => match[1] ?? "");
  }

  test("全角の閉じ括弧でURLが終わり、後ろの文章はリンクにならない", async () => {
    const html = await renderMarkdown(
      "- リリースノート（https://expo.dev/changelog）と、そこからたどれる React Native の変更点",
    );
    expect(html).toContain('href="https://expo.dev/changelog"');
    expect(links(html)).toEqual(["https://expo.dev/changelog"]);
    expect(html).toContain("</a>）と、そこからたどれる React Native の変更点");
  });

  test("パスの無いURLも全角の約物で終わる", async () => {
    expect(links(await renderMarkdown("「https://expo.dev」を見る"))).toEqual(["https://expo.dev"]);
  });

  test("URLの後ろの強調やコードが記法として効く", async () => {
    const html = await renderMarkdown("（https://expo.dev/a）と**強調**と`code`");
    expect(html).toMatch(/<strong[^>]*>強調<\/strong>/);
    expect(html).toMatch(/<code[^>]*>code<\/code>/);
  });

  test("約物で区切ったURLはそれぞれリンクになる", async () => {
    expect(links(await renderMarkdown("https://a.com/x、https://b.com/y。次の文"))).toEqual([
      "https://a.com/x",
      "https://b.com/y",
    ]);
    expect(links(await renderMarkdown("（www.a.com/x）と（www.b.com）"))).toEqual([
      "www.a.com/x",
      "www.b.com",
    ]);
  });

  test("約物の手前にある半角の句読点もリンクから外れる", async () => {
    expect(links(await renderMarkdown("(https://a.com/x).）と"))).toEqual(["https://a.com/x"]);
  });

  test("URL中の日本語と半角括弧はリンクに残る", async () => {
    const url = "https://ja.wikipedia.org/wiki/スター・ウォーズ_(映画)";
    expect(links(await renderMarkdown(`${url} を見る`))).toEqual([url]);
  });

  test("記法で範囲を明示したリンクは約物を含んでいても切らない", async () => {
    const html = await renderMarkdown("<https://a.com/x、y> [t](https://a.com/x、y)");
    expect(links(html)).toEqual(["https://a.com/x、y", "t"]);
    expect(html.match(/href="https:\/\/a\.com\/x%E3%80%81y"/g)?.length).toBe(2);
  });

  test("コメント本文でも同じ位置で終わる", async () => {
    expect(links(await renderCommentMarkdown("（https://a.com/x）と、"))).toEqual([
      "https://a.com/x",
    ]);
  });
});

describe("renderMarkdown - unsafe url", () => {
  test("javascript:リンクはhrefを失い、テキストだけが残る", async () => {
    const html = await renderMarkdown("[click](javascript:alert(1))");
    expect(html).not.toContain("href=");
    expect(html).toContain("data-mdecho-blocked");
    expect(html).toContain(">click</a>");
  });

  test("弾いたリンクには元のURLを載せたtitleが付く", async () => {
    const html = await renderMarkdown("[click](javascript:alert(1))");
    expect(html).toContain('title="mdechoが安全でないURLを弾きました: javascript:alert(1)"');
  });

  test("自動リンク(<javascript:...>)も弾く", async () => {
    const html = await renderMarkdown("<javascript:alert(1)>");
    expect(html).not.toContain("href=");
    expect(html).toContain("data-mdecho-blocked");
  });

  test("実体参照で綴りを隠したjavascript:も弾く", async () => {
    const html = await renderMarkdown("[x](java&#115;cript:alert(1))");
    expect(html).not.toContain("href=");
    expect(html).toContain("data-mdecho-blocked");
  });

  test("大文字混ぜのJaVaScRiPt:も弾く", async () => {
    const html = await renderMarkdown("[x](JaVaScRiPt:alert(1))");
    expect(html).not.toContain("href=");
    expect(html).toContain("data-mdecho-blocked");
  });

  test("先頭に空白を挟んだjavascript:も弾く", async () => {
    const html = await renderMarkdown("[x](  javascript:alert(1))");
    expect(html).not.toContain("href=");
    expect(html).toContain("data-mdecho-blocked");
  });

  test("vbscript:とfile:とdata:text/htmlも弾く", async () => {
    for (const url of ["vbscript:msgbox(1)", "file:///etc/passwd", "data:text/html,x"]) {
      const html = await renderMarkdown(`[x](${url})`);
      expect(html).not.toContain("href=");
      expect(html).toContain("data-mdecho-blocked");
    }
  });

  test("弾いたリンクにはtarget=_blankが付かない", async () => {
    const html = await renderMarkdown("[x](javascript:alert(1))");
    expect(html).not.toContain("target=");
    expect(html).not.toContain("rel=");
  });

  test("javascript:の画像はaltテキストのspanへ差し替わる", async () => {
    const html = await renderMarkdown("![説明](javascript:alert(1))");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("src=");
    expect(html).toContain("data-mdecho-blocked");
    expect(html).toContain(">説明</span>");
  });

  test("altが空の画像を弾くとspanの中身は空になる(文言はCSSが補う)", async () => {
    const html = await renderMarkdown("![](javascript:alert(1))");
    expect(html).not.toContain("<img");
    expect(html).toMatch(/<span[^>]*data-mdecho-blocked[^>]*><\/span>/);
  });

  test("data:image/svg+xmlの画像は弾く(SVGはscriptを持てるため)", async () => {
    const html = await renderMarkdown("![x](data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)");
    expect(html).not.toContain("<img");
    expect(html).toContain("data-mdecho-blocked");
  });

  test("data:image/pngの画像はそのまま表示する", async () => {
    const html = await renderMarkdown("![x](data:image/png;base64,iVBORw0KGgo=)");
    expect(html).toContain('src="data:image/png;base64,iVBORw0KGgo="');
    expect(html).not.toContain("data-mdecho-blocked");
  });

  test("data:はリンクとしては画像MIMEでも通さない", async () => {
    const html = await renderMarkdown("[x](data:image/png;base64,iVBORw0KGgo=)");
    expect(html).not.toContain("href=");
    expect(html).toContain("data-mdecho-blocked");
  });

  test("相対パス・ページ内リンク・http(s)・mailtoは弾かない", async () => {
    const source =
      "[a](./foo.md) ![b](./a.png) [c](#head) [d](https://example.com) [e](mailto:a@b.c)";
    const html = await renderMarkdown(source);
    expect(html).not.toContain("data-mdecho-blocked");
    expect(html).toContain('href="./foo.md"');
    expect(html).toContain('src="./a.png"');
    expect(html).toContain('href="#head"');
    expect(html).toContain('href="mailto:a@b.c"');
  });

  test("リンク内の強調などの子要素は残る", async () => {
    const html = await renderMarkdown("[**bold**](javascript:alert(1))");
    expect(html).toContain("<strong");
    expect(html).toContain("bold");
  });

  test("コメント本文のjavascript:リンクと画像も弾く", async () => {
    const html = await renderCommentMarkdown("[c](javascript:alert(1)) ![ci](javascript:alert(1))");
    expect(html).not.toContain("href=");
    expect(html).not.toContain("<img");
    expect(html.match(/data-mdecho-blocked/g)?.length).toBe(2);
  });

  test("splitSentences:falseでも弾く", async () => {
    const html = await renderMarkdown("[x](javascript:alert(1))", { splitSentences: false });
    expect(html).not.toContain("href=");
    expect(html).toContain("data-mdecho-blocked");
  });
});

describe("renderMarkdown - heading id", () => {
  test("見出しにGitHubと同じ規則のidが付く", async () => {
    const html = await renderMarkdown("## My Heading!");
    expect(html).toContain('id="my-heading"');
  });

  test("日本語の見出しはそのままidになり、Markdownに書いたアンカーと一致する", async () => {
    const html = await renderMarkdown("[jump](#みだし2)\n\n## みだし2");
    expect(html).toContain('id="みだし2"');
  });

  test("同じ見出しが複数あるときは連番が付く", async () => {
    const html = await renderMarkdown("## 概要\n\n## 概要");
    expect(html).toContain('id="概要"');
    expect(html).toContain('id="概要-1"');
  });

  test("h1からh6まで振る", async () => {
    const html = await renderMarkdown("# a\n\n## b\n\n### c\n\n#### d\n\n##### e\n\n###### f");
    for (const name of ["a", "b", "c", "d", "e", "f"]) {
      expect(html).toContain(`id="${name}"`);
    }
  });

  test("コメント本文の見出しにはidを付けない(本文側と衝突するため)", async () => {
    const html = await renderCommentMarkdown("## My Heading");
    expect(html).toContain("<h2");
    expect(html).not.toContain("id=");
  });
});

describe("renderMarkdown resolveRelativeUrl", () => {
  const resolveRelativeUrl = async (path: string, kind: "link" | "image") => ({
    url: `/resolved/${kind}/${path}`,
  });

  test("相対パスのリンクと画像を解決し、`?`や`#`以降は残す", async () => {
    const html = await renderMarkdown(
      "[a](./a.md#見出し) ![b](img/b.png?v=1)",
      {},
      { resolveRelativeUrl },
    );
    expect(html).toContain(`href="/resolved/link/./a.md#${encodeURIComponent("見出し")}"`);
    expect(html).toContain('src="/resolved/image/img/b.png?v=1"');
  });

  test("ページ内リンク・外部URL・スキーム相対のURLは書き換えない", async () => {
    const html = await renderMarkdown(
      "[a](#top) [b](https://example.com/x) [c](//example.com/x) [d](mailto:a@example.com)",
      {},
      { resolveRelativeUrl },
    );
    expect(html).not.toContain("/resolved/");
  });

  test("先頭が`/`のパスも解決する関数に渡す", async () => {
    const html = await renderMarkdown("[a](/abs.md)", {}, { resolveRelativeUrl });
    expect(html).toContain('href="/resolved/link//abs.md"');
  });

  test("解決できなかったものは書かれたまま残す", async () => {
    const html = await renderMarkdown(
      "[a](../out.md)",
      {},
      { resolveRelativeUrl: async () => undefined },
    );
    expect(html).toContain('href="../out.md"');
  });

  test("選択肢が返ってきたリンクには、`#`以降も付けた選択肢をJSONで載せる", async () => {
    const html = await renderMarkdown(
      "[a](a.md#x)",
      {},
      {
        resolveRelativeUrl: async () => ({
          url: "/docs/a.md",
          choices: [
            { base: "file", url: "/docs/a.md" },
            { base: "root", url: "/a.md" },
          ],
        }),
      },
    );
    expect(html).toContain('href="/docs/a.md#x"');
    const match = /data-mdecho-link-choices="([^"]*)"/.exec(html);
    expect(JSON.parse((match?.[1] ?? "").replaceAll("&#x22;", '"'))).toEqual([
      { base: "file", url: "/docs/a.md#x" },
      { base: "root", url: "/a.md#x" },
    ]);
  });
});
