import { describe, expect, test } from "bun:test";
import { annotateHtmlLines, extractHtmlTitle } from "./annotate-lines.ts";

describe("annotateHtmlLines", () => {
  test("開始タグに開始行と終了行を差し込む", () => {
    const source = ["<div>", "  <p>a</p>", "</div>"].join("\n");
    expect(annotateHtmlLines(source)).toBe(
      [
        '<div data-mdecho-line="1" data-mdecho-line-end="3">',
        '  <p data-mdecho-line="2" data-mdecho-line-end="2">a</p>',
        "</div>",
      ].join("\n"),
    );
  });

  test("元の属性の書き方やタグ名の大文字はそのまま残す", () => {
    const source = "<DIV class='x' data-a=1>&amp;</DIV>";
    expect(annotateHtmlLines(source)).toBe(
      '<DIV data-mdecho-line="1" data-mdecho-line-end="1" class=\'x\' data-a=1>&amp;</DIV>',
    );
  });

  test("画面に出ない要素とhtml/head/bodyには付けない", () => {
    const source = [
      "<!doctype html>",
      "<html><head><title>t</title><style>p{}</style></head>",
      "<body><script>if (a < b) {}</script><br></body></html>",
    ].join("\n");
    expect(annotateHtmlLines(source)).toBe(
      [
        "<!doctype html>",
        "<html><head><title>t</title><style>p{}</style></head>",
        '<body><script>if (a < b) {}</script><br data-mdecho-line="3" data-mdecho-line-end="3"></body></html>',
      ].join("\n"),
    );
  });

  test("閉じタグを省略した要素は、パーサーが閉じた位置(次の要素の手前)までとする", () => {
    const source = ["<ul>", "  <li>a", "  <li>b", "</ul>"].join("\n");
    const result = annotateHtmlLines(source);
    expect(result).toContain('<li data-mdecho-line="2" data-mdecho-line-end="3">a');
    expect(result).toContain('<ul data-mdecho-line="1" data-mdecho-line-end="4">');
  });

  test("SVGの中の要素にも付ける", () => {
    const source = "<svg><linearGradient id='g'></linearGradient></svg>";
    expect(annotateHtmlLines(source)).toBe(
      '<svg data-mdecho-line="1" data-mdecho-line-end="1"><linearGradient data-mdecho-line="1" data-mdecho-line-end="1" id=\'g\'></linearGradient></svg>',
    );
  });
});

describe("annotateHtmlLines: pre", () => {
  test("中身の始まる行を付ける。開始タグ直後の改行は捨てられるので次の行になる", () => {
    const source = ["<pre>", "a", "b</pre>"].join("\n");
    expect(annotateHtmlLines(source)).toContain(
      '<pre data-mdecho-line="1" data-mdecho-line-end="3" data-mdecho-content-line="2">',
    );
  });

  test("開始タグの直後に中身が続くなら同じ行", () => {
    const source = ["<pre><code>a", "b</code></pre>"].join("\n");
    expect(annotateHtmlLines(source)).toContain(
      '<pre data-mdecho-line="1" data-mdecho-line-end="2" data-mdecho-content-line="1">',
    );
  });

  test("開始タグが複数行にまたがるなら、閉じた行を基準にする", () => {
    const source = ["<pre", '  class="x">', "a</pre>"].join("\n");
    expect(annotateHtmlLines(source)).toContain('data-mdecho-content-line="3"');
  });
});

describe("extractHtmlTitle", () => {
  test("titleの中身を返す", () => {
    expect(extractHtmlTitle("<title> レポート </title><p>x</p>")).toBe("レポート");
  });

  test("無いか空ならundefined", () => {
    expect(extractHtmlTitle("<p>x</p>")).toBeUndefined();
    expect(extractHtmlTitle("<title> </title>")).toBeUndefined();
  });
});
