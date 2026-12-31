/**
 * 保存済みコメントを開く操作の検査。
 * 実行には`bun run build`と`bunx playwright install chromium`が要る。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import { type Harness, openMarkdown } from "./harness.ts";

const SOURCE = `# 題名

コメントを付ける段落です。

後ろの段落です。
`;
// 表示が入力欄より背が高くなる文面にして、2回目のクリックが入力欄の外に当たる場合も通す
const COMMENT = Array.from({ length: 6 }, (_, i) => `## 見出し${i + 1}`).join("\n\n");

let dir: string;
let harness: Harness;
let page: Page;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "mdecho-comment-"));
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

const view = () => page.locator(".mdecho-comment-view");
const textarea = () => page.locator(".mdecho-comment-editor textarea");

beforeEach(async () => {
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(harness.url);
  await page.getByText("コメントを付ける段落です。").dblclick();
  await textarea().fill(COMMENT);
  await page.locator(".mdecho-comment-save").click();
  await view().locator("h2").nth(5).waitFor();
});

/** 表示の上端・中央・下端。編集欄に切り替わると、2回目のクリックが当たる部品が変わる */
const POSITIONS = [
  ["行番号の札", 0.02],
  ["中央", 0.5],
  ["下端", 0.98],
] as const;

describe("保存済みコメント", () => {
  for (const [name, ratio] of POSITIONS) {
    test(`ダブルクリックして開いても、そのまま入力できる(${name})`, async () => {
      const box = await view().boundingBox();
      if (!box) throw new Error("コメントが表示されていない");
      await page.mouse.dblclick(box.x + 30, box.y + box.height * ratio);
      await page.keyboard.type("追記");
      expect(await textarea().count()).toBe(1);
      expect(await textarea().inputValue()).toBe(`${COMMENT}追記`);
    });
  }

  test("1回のクリックで開くと末尾から入力でき、続くダブルクリックは単語を選べる", async () => {
    await view().click();
    await page.keyboard.type(" word");
    expect(await textarea().inputValue()).toBe(`${COMMENT} word`);

    await textarea().dblclick({ position: { x: 40, y: 20 } });
    const selected = await textarea().evaluate(
      (el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart,
    );
    expect(selected).toBeGreaterThan(0);
  });
});
