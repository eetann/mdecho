import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { DEFAULT_CONFIG } from "../config/defaults.ts";
import { startServer, type StartServerResult } from "./start.ts";

// 句点分割はレンダリング結果のHTMLを膨らませるだけなので、関係ないテストでは切っておく。
const NO_SPLIT = { splitSentences: false };

// styles.cssのセレクタにも同じ文字列が現れるため、JSON埋め込みされたbodyHtml側の
// spanだけを見分けられるようにエスケープ後の形で比べる。
const SENTENCE_SPAN = 'class=\\"mdecho-sentence\\"';

/** ページに埋め込まれた初期データ(id="mdecho-data")を取り出す */
function readInitialData(html: string): {
  entries: { [key: string]: string }[];
  changedLines?: { start: number; end: number }[];
} {
  const match = /<script id="mdecho-data"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  return JSON.parse(match?.[1] ?? "null");
}

let running: StartServerResult | undefined;
let dir: string | undefined;

afterEach(async () => {
  await running?.close();
  running = undefined;
  if (dir) {
    await rm(dir, { recursive: true, force: true });
    dir = undefined;
  }
});

describe("startServer", () => {
  test("Markdownと同じディレクトリの画像を配信する", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );
    await writeFile(join(dir, "pic.png"), pngBytes);
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n\n![画像](./pic.png)\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const indexRes = await fetch(running.url);
    const html = await indexRes.text();
    // bodyHtmlはJSON埋め込み時に"<"が"\u003c"へエスケープされるため、その後ろの部分だけ検証する
    // 相対パスは配信範囲のルートからの絶対URLへ書き換わる
    expect(html).toContain('img src=\\"/pic.png\\"');

    const imageRes = await fetch(new URL("./pic.png", running.url));
    expect(imageRes.status).toBe(200);
    expect(imageRes.headers.get("content-type")).toBe("image/png");
    expect(await imageRes.bytes()).toEqual(pngBytes);
  });

  test("画像以外のファイルは同じディレクトリにあっても配信しない", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# エントリ\n");
    await writeFile(join(dir, ".env"), "SECRET=topsecret\n");
    await writeFile(join(dir, "code.ts"), "export const a = 1;\n");
    await writeFile(join(dir, "archive.zip"), "zip");
    await mkdir(join(dir, ".hidden"));
    await writeFile(join(dir, ".hidden", "notes.txt"), "hidden notes\n");
    await mkdir(join(dir, "sub"));
    await writeFile(join(dir, "sub", "id_rsa"), "PRIVATE KEY\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    for (const path of [
      "./.env",
      "./code.ts",
      "./archive.zip",
      "./.hidden/notes.txt",
      "./sub/id_rsa",
    ]) {
      const res = await fetch(new URL(path, running.url));
      expect(res.status).toBe(404);
      const body = await res.text();
      expect(body).not.toContain("topsecret");
      expect(body).not.toContain("PRIVATE KEY");
      expect(body).not.toContain("hidden notes");
    }
  });

  test("ディレクトリ外を指す.mdのsymlinkも辿らない", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    await writeFile(join(dir, "secret.md"), "# ひみつ\n\nSECRET-OUTSIDE\n");
    await mkdir(join(dir, "docs"));
    const filePath = join(dir, "docs", "doc.md");
    await writeFile(filePath, "# エントリ\n");
    await symlink(join(dir, "secret.md"), join(dir, "docs", "escape.md"));

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const res = await fetch(new URL("./escape.md", running.url));
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("SECRET-OUTSIDE");
  });

  test("ディレクトリ外を指すsymlinkは辿らない", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    await writeFile(join(dir, "secret.png"), "outside secret");
    await mkdir(join(dir, "docs"));
    const filePath = join(dir, "docs", "doc.md");
    await writeFile(filePath, "# エントリ\n");
    await symlink(join(dir, "secret.png"), join(dir, "docs", "escape.png"));

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const res = await fetch(new URL("./escape.png", running.url));
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("outside secret");
  });

  test("配信する画像にはスクリプトを封じるヘッダを付ける", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# エントリ\n");
    await writeFile(join(dir, "diagram.svg"), "<svg xmlns='http://www.w3.org/2000/svg'></svg>");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const res = await fetch(new URL("./diagram.svg", running.url));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  test("設定したフォントを<head>のCSSとして注入する", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");

    running = await startServer([filePath], {
      lineBreakOverride: NO_SPLIT,
      config: { ...DEFAULT_CONFIG, font: { body: ["Inter"], code: ["JetBrains Mono"] } },
    });

    const html = await (await fetch(running.url)).text();
    expect(html).toContain("--font-sans: Inter, var(--mdecho-default-font-body);");
    expect(html).toContain('--font-mono: "JetBrains Mono", var(--mdecho-default-font-code);');
    // styles.cssより後に置かれないと上書きできない
    expect(html.indexOf("mdecho-config-style")).toBeGreaterThan(
      html.indexOf("--mdecho-default-font-body:"),
    );
  });

  test("フォント未設定なら余計なstyleを注入しない", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const html = await (await fetch(running.url)).text();
    expect(html).not.toContain("mdecho-config-style");
  });

  test("設定した色を<head>のCSSとして注入する", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");

    running = await startServer([filePath], {
      lineBreakOverride: NO_SPLIT,
      config: {
        ...DEFAULT_CONFIG,
        theme: { mode: "dark", light: { primary: "#1f6feb" }, dark: { "base-100": "#000000" } },
      },
    });

    const html = await (await fetch(running.url)).text();
    expect(html).toContain('[data-theme="light"] {\n  --color-primary: #1f6feb;');
    expect(html).toContain('[data-theme="dark"] {\n  --color-base-100: #000000;');
  });

  test("配色を決めるスクリプトを<head>に入れる", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");

    running = await startServer([filePath], {
      lineBreakOverride: NO_SPLIT,
      config: { ...DEFAULT_CONFIG, theme: { mode: "dark", light: {}, dark: {} } },
    });

    const html = await (await fetch(running.url)).text();
    expect(html).toContain('<script id="mdecho-theme-boot">');
    expect(html).toContain('var m="dark"');
    // 最初の描画より前に決まらないとダークで開いたときに一瞬ライトが見える
    expect(html.indexOf("mdecho-theme-boot")).toBeLessThan(html.indexOf("</head>"));
  });

  test("色の上書きが無くてもブートスクリプトだけは入れる", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const html = await (await fetch(running.url)).text();
    expect(html).not.toContain("mdecho-config-style");
    expect(html).toContain('var m="system"');
  });

  test("設定モーダル用の設定を初期データに埋め込む", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");
    const configFile = join(dir, "config.jsonc");

    running = await startServer([filePath], {
      lineBreakOverride: NO_SPLIT,
      config: { ...DEFAULT_CONFIG, font: { body: ["Inter"], code: [] } },
      configFile,
    });

    const html = await (await fetch(running.url)).text();
    expect(html).toContain('"editable":true');
    expect(html).toContain('"body":["Inter"]');
  });

  test("POST /api/configが設定ファイルへ書き込み、以降の表示にも反映する", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");
    const configFile = join(dir, "config.jsonc");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT, configFile });

    const res = await fetch(new URL("./api/config", running.url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ font: { body: ["Meiryo"], code: ["Consolas"] } }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      font: { body: ["Meiryo"], code: ["Consolas"] },
      lineBreak: { splitSentences: true, singleNewline: true },
      layout: { contentWidth: 1024, fontSize: 16, lineHeight: 1.75 },
      theme: { mode: "system", light: {}, dark: {} },
      link: { base: "ask" },
      clipboard: { format: "grouped" },
      warnings: [],
    });
    // 色はUIから編集しないため、書き戻されるのはtheme.modeだけ。
    expect(JSON.parse(await readFile(configFile, "utf-8"))).toEqual({
      font: { body: ["Meiryo"], code: ["Consolas"] },
      lineBreak: { splitSentences: true, singleNewline: true },
      layout: { contentWidth: 1024, fontSize: 16, lineHeight: 1.75 },
      theme: { mode: "system" },
      link: { base: "ask" },
      clipboard: { format: "grouped" },
    });

    const html = await (await fetch(running.url)).text();
    expect(html).toContain("--font-sans: Meiryo, var(--mdecho-default-font-body);");
  });

  test("配色の保存で、送り返された色の上書きが消えない", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");
    const configFile = join(dir, "config.jsonc");
    const theme = { mode: "system" as const, light: {}, dark: { "base-100": "#000000" } };

    running = await startServer([filePath], {
      lineBreakOverride: NO_SPLIT,
      config: { ...DEFAULT_CONFIG, theme },
      configFile,
    });

    // クライアントはモードだけ変えて、色はそのまま載せ直して送る。
    const res = await fetch(new URL("./api/config", running.url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ theme: { ...theme, mode: "dark" } }),
    });
    expect(res.status).toBe(200);

    // ファイルへ書き戻すのはmodeだけ(色は手書きの領分なのでjsoncを触らない)。
    expect(JSON.parse(await readFile(configFile, "utf-8")).theme).toEqual({ mode: "dark" });

    // 保存後の表示でも色の上書きが効き続ける。
    const html = await (await fetch(running.url)).text();
    expect(html).toContain('[data-theme="dark"] {\n  --color-base-100: #000000;');
    expect(html).toContain('var m="dark"');
  });

  test("POST /api/configは使えないフォント名を弾いて警告を返す", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");
    const configFile = join(dir, "config.jsonc");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT, configFile });

    const res = await fetch(new URL("./api/config", running.url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ font: { body: ["Meiryo (メイリオ)", "Inter"] } }),
    });
    const body = (await res.json()) as { font: { body: string[] }; warnings: string[] };
    expect(body.font.body).toEqual(["Inter"]);
    expect(body.warnings).toHaveLength(1);
  });

  test("書き戻せない形式の設定ファイルならPOST /api/configを拒否する", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");

    running = await startServer([filePath], {
      lineBreakOverride: NO_SPLIT,
      configFile: join(dir, "config.yaml"),
    });

    const html = await (await fetch(running.url)).text();
    expect(html).toContain('"editable":false');

    const res = await fetch(new URL("./api/config", running.url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ font: { body: ["Meiryo"] } }),
    });
    expect(res.status).toBe(400);
  });

  test("外部サイトからのPOST /api/configは弾き、設定ファイルも作らない", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");
    const configFile = join(dir, "config.jsonc");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT, configFile });

    // プリフライトの要らない単純リクエストの形。Content-Typeを見ずにJSONとして読めてしまう。
    const res = await fetch(new URL("./api/config", running.url), {
      method: "POST",
      headers: { "content-type": "text/plain;charset=UTF-8", origin: "https://evil.example" },
      body: JSON.stringify({ font: { body: ["Comic Sans MS"] } }),
    });
    expect(res.status).toBe(415);
    expect(await readFile(configFile, "utf-8").catch(() => undefined)).toBeUndefined();

    // JSONで送り直してもオリジンで落とす。
    const jsonRes = await fetch(new URL("./api/config", running.url), {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify({ font: { body: ["Comic Sans MS"] } }),
    });
    expect(jsonRes.status).toBe(403);
    expect(await readFile(configFile, "utf-8").catch(() => undefined)).toBeUndefined();
  });

  test("ブラウザが付けるヘッダのままのPOST /api/configは通す", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");
    const configFile = join(dir, "config.jsonc");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT, configFile });

    const res = await fetch(new URL("./api/config", running.url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "sec-fetch-site": "same-origin",
        origin: new URL(running.url).origin,
      },
      body: JSON.stringify({ font: { body: ["Meiryo"] } }),
    });
    expect(res.status).toBe(200);
    expect(JSON.parse(await readFile(configFile, "utf-8")).font).toEqual({
      body: ["Meiryo"],
      code: [],
    });
  });

  test("設定ファイルのlineBreakがレンダリングに効く", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "AはBです。そしてBがCなのです。\n");

    running = await startServer([filePath], {
      config: { ...DEFAULT_CONFIG, lineBreak: { splitSentences: false, singleNewline: true } },
    });

    const html = await (await fetch(running.url)).text();
    expect(html).not.toContain(SENTENCE_SPAN);
    expect(html).toContain('"lineBreak":{"splitSentences":false,"singleNewline":true}');
  });

  test("CLIフラグは設定ファイルより優先され、保存後も優先され続ける", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "AはBです。そしてBがCなのです。\n");
    const configFile = join(dir, "config.jsonc");

    running = await startServer([filePath], {
      config: { ...DEFAULT_CONFIG, lineBreak: { splitSentences: true, singleNewline: true } },
      lineBreakOverride: NO_SPLIT,
      configFile,
    });

    expect(await (await fetch(running.url)).text()).not.toContain(SENTENCE_SPAN);

    // モーダルからsplitSentences:trueを保存しても、CLIで明示した指定を上書きしない
    const res = await fetch(new URL("./api/config", running.url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lineBreak: { splitSentences: true, singleNewline: true } }),
    });
    expect(res.status).toBe(200);
    expect(JSON.parse(await readFile(configFile, "utf-8")).lineBreak).toEqual({
      splitSentences: true,
      singleNewline: true,
    });

    expect(await (await fetch(running.url)).text()).not.toContain(SENTENCE_SPAN);
  });

  test("CLIで上書きした項目を初期データに含める", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const html = await (await fetch(running.url)).text();
    expect(html).toContain('"lineBreakOverride":{"splitSentences":false}');
  });

  test("POST /api/configでlineBreakだけ変えても以降の表示に反映する", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "AはBです。そしてBがCなのです。\n");
    const configFile = join(dir, "config.jsonc");

    running = await startServer([filePath], { configFile });
    expect(await (await fetch(running.url)).text()).toContain(SENTENCE_SPAN);

    const res = await fetch(new URL("./api/config", running.url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lineBreak: { splitSentences: false, singleNewline: false } }),
    });
    expect(res.status).toBe(200);

    expect(await (await fetch(running.url)).text()).not.toContain(SENTENCE_SPAN);
  });

  test("`./foo.md`のような相対リンク先も同じサーバーでレンダリングする", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# エントリ\n\n[foo](./foo.md)\n");
    await writeFile(join(dir, "foo.md"), "# foo\n\nfooの本文\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const res = await fetch(new URL("./foo.md", running.url));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("fooの本文");
    expect(html).toContain("<title>foo</title>");
  });

  test("リンク先のクリップボード用パスと相対パスを初期データに埋め込む", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# エントリ\n");
    await mkdir(join(dir, "sub"));
    await writeFile(join(dir, "sub", "bar.md"), "# bar\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const html = await (await fetch(new URL("./sub/bar.md", running.url))).text();
    // AIエージェントに渡す参照は、-fに渡したパスと同じ書き方のまま表示中ファイルを指す
    expect(html).toContain(JSON.stringify(join(dir, "sub", "bar.md")).slice(1, -1));
    expect(html).toContain('"relPath":"sub/bar.md"');
    expect(readInitialData(html).entries).toEqual([
      { url: "/doc.md", relPath: "doc.md", filePath, hash: expect.any(String) },
    ]);
  });

  test("コメントの行番号を付け替えられるよう、原文を初期データに埋め込む", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# エントリ\n\n本文\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const html = await (await fetch(running.url)).text();
    expect(html).toContain('"source":"# エントリ\\n\\n本文\\n"');
  });

  test("エントリのディレクトリの外にあるファイルは開けない", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    await writeFile(join(dir, "secret.md"), "# ひみつ\n");
    await mkdir(join(dir, "docs"));
    const filePath = join(dir, "docs", "doc.md");
    await writeFile(filePath, "# エントリ\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const res = await fetch(new URL("./%2e%2e/secret.md", running.url));
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("ひみつ");
  });

  test("エントリがcwdの配下なら、`../`でエントリのディレクトリより上も辿れる", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    await mkdir(join(dir, "docs"));
    await mkdir(join(dir, "assets"));
    const filePath = join(dir, "docs", "plan.md");
    await writeFile(filePath, "# 計画\n\n[readme](../README.md)\n\n![図](../assets/fig.png)\n");
    await writeFile(join(dir, "README.md"), "# readme\n\nREADMEの本文\n");
    await writeFile(join(dir, "assets", "fig.png"), "png");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT, cwd: dir });

    const html = await (await fetch(running.url)).text();
    expect(html).toContain('href=\\"/README.md\\"');
    expect(html).toContain('img src=\\"/assets/fig.png\\"');
    expect(html).toContain('"relPath":"docs/plan.md"');

    const readme = await fetch(new URL("/README.md", running.url));
    expect(readme.status).toBe(200);
    expect(await readme.text()).toContain("READMEの本文");
    expect((await fetch(new URL("/assets/fig.png", running.url))).status).toBe(200);
  });

  test("Markdownファイル基準で見つからないリンクは、cwd基準で解決する", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    await mkdir(join(dir, ".mywork"));
    await mkdir(join(dir, "docs"));
    const filePath = join(dir, ".mywork", "plan.md");
    await writeFile(filePath, "# 計画\n\n[ガイド](docs/guide.md#使い方)\n\n[無い](nothing.md)\n");
    await writeFile(join(dir, "docs", "guide.md"), "# guide\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT, cwd: dir });

    const html = await (await fetch(running.url)).text();
    // `#`以降はそのまま残す
    expect(html).toContain(`href=\\"/docs/guide.md#${encodeURIComponent("使い方")}\\"`);
    // どちらにも無ければMarkdownファイル基準のまま
    expect(html).toContain('href=\\"/.mywork/nothing.md\\"');
  });

  test("エントリがcwdの外なら、配信範囲はエントリのディレクトリに留める", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    await writeFile(join(dir, "secret.md"), "# ひみつ\n");
    await mkdir(join(dir, "docs"));
    await mkdir(join(dir, "cwd"));
    const filePath = join(dir, "docs", "doc.md");
    await writeFile(filePath, "# エントリ\n\n[secret](../secret.md)\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT, cwd: join(dir, "cwd") });

    const html = await (await fetch(running.url)).text();
    // 範囲外のリンクは書き換えない
    expect(html).toContain('href=\\"../secret.md\\"');
    const res = await fetch(new URL("/%2e%2e/secret.md", running.url));
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("ひみつ");
  });

  test("複数のファイルを指定すると、先頭を`/`で開き、すべてを一覧に載せる", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    await mkdir(join(dir, "docs"));
    await writeFile(join(dir, "docs", "a.md"), "# a\n\nAの本文\n");
    await writeFile(join(dir, "docs", "b.md"), "# b\n\nBの本文\n");

    running = await startServer(["docs/a.md", "docs/b.md"], {
      lineBreakOverride: NO_SPLIT,
      cwd: dir,
    });

    const html = await (await fetch(running.url)).text();
    expect(html).toContain("Aの本文");
    const hash = expect.any(String);
    expect(readInitialData(html).entries).toEqual([
      { url: "/docs/a.md", relPath: "docs/a.md", filePath: "docs/a.md", hash },
      { url: "/docs/b.md", relPath: "docs/b.md", filePath: "docs/b.md", hash },
    ]);
    const b = await (await fetch(new URL("/docs/b.md", running.url))).text();
    expect(b).toContain("Bの本文");
    // 指定したときの書き方のままクリップボードに載る
    expect(b).toContain('"filePath":"docs/b.md"');
  });

  test("一覧のハッシュは、ファイルが書き換わると変わる", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    await writeFile(join(dir, "a.md"), "# a\n");
    await writeFile(join(dir, "b.md"), "# b\n");

    running = await startServer(["a.md", "b.md"], { lineBreakOverride: NO_SPLIT, cwd: dir });

    const before = readInitialData(await (await fetch(running.url)).text()).entries;
    await writeFile(join(dir, "b.md"), "# b 直した\n");
    const after = readInitialData(await (await fetch(running.url)).text()).entries;
    expect(after[0]?.hash).toBe(before[0]?.hash ?? "");
    expect(after[1]?.hash).not.toBe(before[1]?.hash ?? "");
  });

  test("別々の場所のファイルは、それぞれのディレクトリだけを接頭辞付きで配信する", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    await mkdir(join(dir, "cwd"));
    await mkdir(join(dir, "other", "sub"), { recursive: true });
    await writeFile(join(dir, "secret.md"), "# ひみつ\n");
    await writeFile(join(dir, "cwd", "a.md"), "# a\n");
    const other = join(dir, "other", "sub", "b.md");
    await writeFile(other, "# b\n\n[c](./c.md) [root](/c.md) ![図](fig.png)\n");
    await writeFile(join(dir, "other", "sub", "c.md"), "# c\n\nCの本文\n");
    await writeFile(join(dir, "other", "sub", "fig.png"), "png");

    running = await startServer(["a.md", other], {
      lineBreakOverride: NO_SPLIT,
      cwd: join(dir, "cwd"),
    });

    const html = await (await fetch(new URL("/~2/b.md", running.url))).text();
    expect(html).toContain('"relPath":"~2/b.md"');
    expect(html).toContain('href=\\"/~2/c.md\\"');
    // 先頭が`/`のリンクも、そのファイルのルート基準になる
    expect(html.match(/href=\\"\/~2\/c\.md\\"/g)).toHaveLength(2);
    expect(html).toContain('img src=\\"/~2/fig.png\\"');

    expect(await (await fetch(new URL("/~2/c.md", running.url))).text()).toContain("Cの本文");
    expect((await fetch(new URL("/~2/fig.png", running.url))).status).toBe(200);
    // 2つのディレクトリの共通の祖先は配信しない
    for (const path of [
      "/~2/%2e%2e/%2e%2e/secret.md",
      "/%2e%2e/secret.md",
      "/~2/../other/sub/c.md",
    ]) {
      const res = await fetch(new URL(path, running.url));
      expect(res.status).toBe(404);
      expect(await res.text()).not.toContain("ひみつ");
    }
  });

  test("存在しないパスは404を返す", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n\n本文\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    for (const path of ["./not-exist.png", "./not-exist.md"]) {
      const res = await fetch(new URL(path, running.url));
      expect(res.status).toBe(404);
      const html = await res.text();
      // エントリのファイルへ戻る導線だけ出す
      expect(html).toContain("doc.md に戻る");
      expect(html).not.toContain("本文");
    }
  });

  test("リンク先を開いたタブにも、そのファイルの変更を通知する", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# エントリ\n");
    const linkedPath = join(dir, "foo.md");
    await writeFile(linkedPath, "# foo\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const res = await fetch(new URL("./events?path=%2Ffoo.md", running.url));
    const reader = res.body?.getReader();
    if (!reader) throw new Error("通知の応答に本文がありません");

    // 監視対象への追加が済む前の書き込みは取りこぼすため、届くまで書き換え続ける。
    // 通知側のデバウンスより間隔を長くしないと、待ち続けても発火しない。
    const touch = setInterval(() => {
      void writeFile(linkedPath, `# foo ${Date.now()}\n`);
    }, 500);
    try {
      let received = "";
      while (!received.includes("event: reload")) {
        const { value, done } = await reader.read();
        if (done) break;
        received += new TextDecoder().decode(value);
      }
      expect(received).toContain("event: reload");
    } finally {
      clearInterval(touch);
      await reader.cancel();
    }
  });

  // DNS rebindingではブラウザが127.0.0.1へ繋ぎつつ、Hostには攻撃者のドメインを載せてくる。
  // fetchはHostを差し替えられないため、node:httpで直接送る。
  test("Hostがループバックでないリクエストは、Markdownも画像も返さない", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n\nひみつ\n");
    await writeFile(join(dir, "pic.png"), "png");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });
    const { port } = new URL(running.url);

    const getWithHost = (path: string, host: string) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = request({ host: "127.0.0.1", port, path, headers: { host } }, (res) => {
          let body = "";
          res.setEncoding("utf-8");
          res.on("data", (chunk: string) => (body += chunk));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
        });
        req.on("error", reject);
        req.end();
      });

    for (const path of ["/", "/doc.md", "/pic.png", "/api/fonts"]) {
      const res = await getWithHost(path, `evil.example:${port}`);
      expect(res.status).toBe(403);
      expect(res.body).not.toContain("ひみつ");
    }

    // WSLではWindows側のブラウザから127.0.0.1で開くため、localhostと両方で見られること。
    for (const host of [`localhost:${port}`, `127.0.0.1:${port}`]) {
      const res = await getWithHost("/", host);
      expect(res.status).toBe(200);
      expect(res.body).toContain("ひみつ");
    }
  });

  test("gitBaseを渡すと、表示するファイルの変更行を初期データに載せる", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    await $`git init -q -b main && git config user.email t@example.com && git config user.name t`.cwd(
      dir,
    );
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "# タイトル\n\n本文\n");
    await $`git add -A && git commit -q -m init`.cwd(dir);
    await writeFile(filePath, "# タイトル\n\n直した本文\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT, gitBase: "@" });
    const withGit = readInitialData(await (await fetch(running.url)).text());
    expect(withGit.changedLines).toEqual([{ start: 3, end: 3 }]);
    await running.close();

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });
    const withoutGit = readInitialData(await (await fetch(running.url)).text());
    expect(withoutGit.changedLines).toBeUndefined();
  });

  test("HTMLはシェルを返し、iframe用のクエリが付いたときだけ行番号付きのHTML本体を返す", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "report.html");
    await writeFile(filePath, "<title>レポート</title>\n<p>本文</p>\n");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const shell = await (await fetch(running.url)).text();
    const data = readInitialData(shell) as unknown as {
      kind: string;
      title: string;
      source: string;
    };
    expect(data.kind).toBe("html");
    expect(data.title).toBe("レポート");
    expect(data.source).toBe("<title>レポート</title>\n<p>本文</p>\n");

    const frameRes = await fetch(new URL("/report.html?mdecho-frame=1", running.url));
    expect(frameRes.status).toBe(200);
    expect(await frameRes.text()).toBe(
      '<title>レポート</title>\n<p data-mdecho-line="2" data-mdecho-line-end="2">本文</p>\n',
    );
  });

  test("Markdownからリンクした.htmlも開ける", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "doc.md");
    await writeFile(filePath, "[r](./report.html)\n");
    await writeFile(join(dir, "report.html"), "<p>x</p>");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    const res = await fetch(new URL("/report.html", running.url));
    expect(res.status).toBe(200);
    expect((readInitialData(await res.text()) as unknown as { kind: string }).kind).toBe("html");
  });

  test("HTMLが読み込むCSSとJSは配信し、他サイトからは読めないヘッダを付ける", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    const filePath = join(dir, "report.html");
    await writeFile(filePath, "<link rel=stylesheet href=style.css><script src=app.js></script>");
    await writeFile(join(dir, "style.css"), "p{}");
    await writeFile(join(dir, "app.js"), "1");
    await writeFile(join(dir, "data.json"), "{}");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT });

    for (const path of ["/style.css", "/app.js"]) {
      const res = await fetch(new URL(path, running.url));
      expect(res.status).toBe(200);
      expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    }
    expect((await fetch(new URL("/data.json", running.url))).status).toBe(404);
  });

  test("サブディレクトリのHTMLを`/`で開いても、iframeはファイル本来のパスから読む", async () => {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    await $`git init -q ${dir}`;
    await mkdir(join(dir, "docs"));
    const filePath = join(dir, "docs", "report.html");
    await writeFile(filePath, "<link rel=stylesheet href=./style.css><p>x</p>");

    running = await startServer([filePath], { lineBreakOverride: NO_SPLIT, cwd: dir });

    const data = readInitialData(await (await fetch(running.url)).text()) as unknown as {
      frameSrc: string;
    };
    expect(data.frameSrc).toBe("/docs/report.html?mdecho-frame=1");
  });
});

describe("POST /api/task", () => {
  async function setup(files: Record<string, string>) {
    dir = await mkdtemp(join(tmpdir(), "mdecho-test-"));
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(dir, name), content);
    }
    running = await startServer([join(dir, "doc.md")], { lineBreakOverride: NO_SPLIT });
    const html = await (await fetch(running.url)).text();
    const hash = (readInitialData(html) as unknown as { sourceHash: string }).sourceHash;
    const post = (body: object, headers: Record<string, string> = {}) =>
      fetch(new URL("/api/task", running?.url), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ path: "/", line: 1, checked: true, hash, ...body }),
      });
    return { post, read: (name: string) => readFile(join(dir ?? "", name), "utf-8") };
  }

  test("指定した行のチェックだけを書き換え、続けて次の書き込みもできる", async () => {
    const { post, read } = await setup({ "doc.md": "- [ ] a\r\n- [ ] b\r\n" });
    const first = await post({});
    expect(first.status).toBe(200);
    expect(await read("doc.md")).toBe("- [x] a\r\n- [ ] b\r\n");
    const { hash } = (await first.json()) as { hash: string };
    expect((await post({ line: 2, hash })).status).toBe(200);
    expect(await read("doc.md")).toBe("- [x] a\r\n- [x] b\r\n");
  });

  test("表示した後に変わったファイルは書き換えない", async () => {
    const { post, read } = await setup({ "doc.md": "- [ ] a\n" });
    await writeFile(join(dir ?? "", "doc.md"), "- [ ] 足した行\n- [ ] a\n");
    expect((await post({})).status).toBe(409);
    expect(await read("doc.md")).toBe("- [ ] 足した行\n- [ ] a\n");
  });

  test("配信範囲の外、Markdown以外、項目でない行は書き換えない", async () => {
    const { post, read } = await setup({ "doc.md": "本文\n", "a.txt": "- [ ] a\n" });
    expect((await post({})).status).toBe(422);
    expect((await post({ path: "/a.txt" })).status).toBe(404);
    expect((await post({ path: "/../../etc/passwd" })).status).toBe(404);
    expect(await read("a.txt")).toBe("- [ ] a\n");
  });

  test("別オリジンからの書き込みは弾く", async () => {
    const { post, read } = await setup({ "doc.md": "- [ ] a\n" });
    expect((await post({}, { Origin: "http://evil.example" })).status).toBe(403);
    expect(await read("doc.md")).toBe("- [ ] a\n");
  });
});
