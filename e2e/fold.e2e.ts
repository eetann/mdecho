/**
 * h2の節の折りたたみの検査。
 * 実行には`bun run build`と`bunx playwright install chromium`が要る。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import { type Harness, openMarkdown } from "./harness.ts";

const filler = Array.from({ length: 30 }, (_, i) => `段落${i + 1}です。`).join("\n\n");
const SOURCE = `# 題名

[深い見出しへ](#深い見出し)

## 一章

一章の本文です。

### 深い見出し

${filler}

## 二章は一章より見出しの長い章

二章の本文です。

${filler}
`;

let dir: string;
let harness: Harness;
let page: Page;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "mdecho-fold-"));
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
  await page.locator(".mdecho-line-number").first().waitFor();
});

const lineOf = (text: string) => SOURCE.split("\n").indexOf(text) + 1;
const toggle = (index: number) => page.locator(".mdecho-section-toggle").nth(index);
const body = (text: string) => page.locator(".markdown-body p", { hasText: text });
const lineNumber = (line: number) =>
  page.locator(".mdecho-line-number", { hasText: new RegExp(`^${line}$`) });

/** 行番号と本文の行の、上端の差(px) */
async function gap(line: number): Promise<number> {
  const number = await lineNumber(line).boundingBox();
  const target = await page.locator(`.markdown-body [data-line="${line}"]`).first().boundingBox();
  return Math.abs((number?.y ?? 0) - (target?.y ?? 0));
}

describe("セクションの折りたたみ", () => {
  test("次のh2の手前までを畳み、リロードしても残り、行番号がずれない", async () => {
    const before = await gap(lineOf("二章の本文です。"));
    await toggle(0).click();
    expect(await body("一章の本文です。").isVisible()).toBe(false);
    expect(await body("二章の本文です。").isVisible()).toBe(true);
    await lineNumber(lineOf("一章の本文です。")).waitFor({ state: "detached" });
    expect(Math.abs((await gap(lineOf("二章の本文です。"))) - before)).toBeLessThan(2);

    await page.reload();
    await page.locator(".mdecho-line-number").first().waitFor();
    expect(await body("一章の本文です。").isVisible()).toBe(false);
    await toggle(0).click();
    expect(await body("一章の本文です。").isVisible()).toBe(true);
  });

  test("ボタンは見出しの長さや件数の表示によらず右端に揃う", async () => {
    const iconRight = async (index: number) => {
      const box = await toggle(index).locator("svg").boundingBox();
      return (box?.x ?? 0) + (box?.width ?? 0);
    };
    expect(Math.abs((await iconRight(0)) - (await iconRight(1)))).toBeLessThan(1);
    await body("一章の本文です。").dblclick();
    await page.locator(".mdecho-comment-editor textarea").fill("確認");
    await page.keyboard.press("Control+Enter");
    await page.locator(".mdecho-comment-view").waitFor();
    await toggle(0).click();
    expect(Math.abs((await iconRight(0)) - (await iconRight(1)))).toBeLessThan(1);
  });

  test("畳んだ中の行はj/kで飛ばす", async () => {
    await toggle(0).click();
    for (let i = 0; i < 3; i++) await page.keyboard.press("j");
    expect(await page.locator("[data-mdecho-cursor]").textContent()).toBe(
      "二章は一章より見出しの長い章",
    );
  });

  test("畳んだ中にあるコメントの件数が出る", async () => {
    await body("一章の本文です。").dblclick();
    await page.locator(".mdecho-comment-editor textarea").fill("確認");
    await page.keyboard.press("Control+Enter");
    await page.locator(".mdecho-comment-view").waitFor();
    await toggle(0).click();
    expect(await toggle(0).getAttribute("data-comment-count")).toBe("1");
    expect(await page.locator(".mdecho-comment-view").isVisible()).toBe(false);
  });

  test("目次とページ内リンクの行き先が畳んだ中にあれば開く", async () => {
    for (const link of [
      page.locator(".markdown-body a", { hasText: "深い見出しへ" }),
      page.locator(".mdecho-toc-item", { hasText: "深い見出し" }),
    ]) {
      await toggle(0).click();
      expect(await page.locator(".markdown-body h3").isVisible()).toBe(false);
      await link.click();
      expect(await page.locator(".markdown-body h3").isVisible()).toBe(true);
    }
    // URLに`#見出し`が残っていても、リロードでは畳んだままにする
    await toggle(0).click();
    await page.reload();
    await page.locator(".mdecho-line-number").first().waitFor();
    expect(await page.locator(".markdown-body h3").isVisible()).toBe(false);
  });
});
