/**
 * コードブロックの折り返しと高さ制限の検査。
 * 実行には`bun run build`と`bunx playwright install chromium`が要る。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import { type Harness, openMarkdown } from "./harness.ts";

const LONG_LINE = `const message = "${"長い文字列 ".repeat(60)}";`;
const code = [LONG_LINE, ...Array.from({ length: 80 }, (_, i) => `const v${i + 1} = ${i + 1};`)];
const SOURCE = `# 題名

\`\`\`ts
${code.join("\n")}
\`\`\`

後ろの段落です。
`;

let dir: string;
let harness: Harness;
let page: Page;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "mdecho-code-"));
  const file = join(dir, "a.md");
  await writeFile(file, SOURCE);
  harness = await openMarkdown([file], { cwd: dir });
  page = harness.page;
  page.setDefaultTimeout(5_000);
}, 60_000);

afterAll(async () => {
  await harness?.close();
  if (dir) await rm(dir, { recursive: true });
});

beforeEach(async () => {
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(harness.url);
  await page.locator(".mdecho-code-expand").waitFor();
});

const lineOf = (text: string) => SOURCE.split("\n").indexOf(text) + 1;
const pre = () => page.locator(".markdown-body pre");
const height = async () => (await pre().boundingBox())?.height ?? 0;
const lineNumber = (line: number) =>
  page.locator(".mdecho-line-number", { hasText: new RegExp(`^${line}$`) });

/** 行番号と本文の行の、上端の差(px) */
async function gap(line: number): Promise<number> {
  const number = await lineNumber(line).boundingBox();
  const target = await page.locator(`.markdown-body [data-line="${line}"]`).first().boundingBox();
  return Math.abs((number?.y ?? 0) - (target?.y ?? 0));
}

describe("長いコードブロック", () => {
  test("高さが制限され、隠れた行の番号は出ず、全体を開ける", async () => {
    const clipped = await height();
    expect(clipped).toBeLessThan(600);
    expect(await lineNumber(lineOf("const v80 = 80;")).count()).toBe(0);

    await page.locator(".mdecho-code-expand").click();
    expect(await height()).toBeGreaterThan(clipped);
    await lineNumber(lineOf("const v80 = 80;")).waitFor();
    expect(await gap(lineOf("const v80 = 80;"))).toBeLessThan(8);
  });

  test("折り返すと横スクロールが無くなり、行番号がずれず、リロードしても残る", async () => {
    const overflow = () => pre().evaluate((el) => el.scrollWidth - el.clientWidth);
    const before = await gap(lineOf("const v1 = 1;"));
    expect(await overflow()).toBeGreaterThan(0);

    await pre().hover();
    await page.locator(".mdecho-code-wrap-toggle").click();
    expect(await overflow()).toBeLessThanOrEqual(0);
    expect(Math.abs((await gap(lineOf("const v1 = 1;"))) - before)).toBeLessThan(2);

    await page.reload();
    await page.locator(".mdecho-code-expand").waitFor();
    expect(await overflow()).toBeLessThanOrEqual(0);
  });

  test("j/kで隠れた行へ移動すると全体が開き、閉じるとカーソルが最初の行へ戻る", async () => {
    const clipped = await height();
    for (let i = 0; i < 60; i++) await page.keyboard.press("j");
    expect(await height()).toBeGreaterThan(clipped);
    expect(await page.locator("[data-mdecho-cursor]").isVisible()).toBe(true);

    await page.locator(".mdecho-code-expand").click();
    expect(await height()).toBe(clipped);
    expect(await page.locator("[data-mdecho-cursor]").textContent()).toBe(LONG_LINE);
  });

  test("コメントを付けると全体が開き、コメントが見える", async () => {
    const clipped = await height();
    await page.locator(".markdown-body pre .line", { hasText: "const v5 = 5;" }).dblclick();
    await page.locator(".mdecho-comment-editor textarea").fill("確認");
    await page.keyboard.press("Control+Enter");
    await page.locator(".mdecho-comment-view").waitFor();
    expect(await height()).toBeGreaterThan(clipped);

    // 閉じ直すことはでき、隠れているコメントの件数が分かる
    await page.locator(".mdecho-code-expand").click();
    await page.locator(".mdecho-code-expand", { hasText: "コメント1件" }).waitFor();
    expect(await height()).toBe(clipped);
  });
});
