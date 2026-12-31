/**
 * `--git`で削除された行が元の位置に出て、行番号やコメントがずれないかの検査。
 * 実行には`bun run build`と`bunx playwright install chromium`が要る。
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import type { Page } from "playwright";
import { type Harness, openMarkdown } from "./harness.ts";

const BEFORE = `削除する先頭の行。

# 題名

書き換える前の文です。
残る文です。

- 項目1
- 消す項目
- 項目3

1. 一
2. 消す番号
3. 三

| 項目 | 値 |
| --- | --- |
| 消す行 | 0 |
| a | 1 |

\`\`\`js
const a = 1;
const removed = 2;
const c = 3;
\`\`\`

## 節

本文です。

削除する末尾の行。
`;

const AFTER = BEFORE.replace("削除する先頭の行。\n\n", "")
  .replace("書き換える前の文です。", "書き換えた後の文です。")
  .replace("- 消す項目\n", "")
  .replace("2. 消す番号\n", "")
  .replace("| 消す行 | 0 |\n", "")
  .replace("const removed = 2;\n", "")
  .replace("\n削除する末尾の行。\n", "");

let dir: string;
let harness: Harness;
let page: Page;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "mdecho-deleted-"));
  const file = join(dir, "a.md");
  await writeFile(file, BEFORE);
  await $`git init -q -b main && git config user.email t@example.com && git config user.name t`.cwd(
    dir,
  );
  await $`git add -A && git commit -q -m init`.cwd(dir);
  await writeFile(file, AFTER);
  harness = await openMarkdown([file], { cwd: dir, gitBase: "main" });
  page = harness.page;
  page.setDefaultTimeout(3_000);
}, 60_000);

afterAll(async () => {
  await harness?.close();
  if (dir) await rm(dir, { recursive: true });
});

const deleted = () => page.locator(".markdown-body .mdecho-deleted");
const lineNumbers = () => page.locator(".mdecho-line-number").allTextContents();
const editor = () => page.locator(".mdecho-comment-editor textarea");

/** 削除行と、その後ろに来る本文の上下関係 */
async function isAbove(removed: string, kept: string): Promise<boolean> {
  const upper = await deleted().filter({ hasText: removed }).boundingBox();
  const lower = await page.locator(".markdown-body").getByText(kept).last().boundingBox();
  return upper !== null && lower !== null && upper.y < lower.y;
}

/** 行番号が、その行の本文と同じ高さにあるか */
async function isAligned(line: number): Promise<boolean> {
  const number = await page
    .locator(".mdecho-line-number", { hasText: new RegExp(`^${line}$`) })
    .first()
    .boundingBox();
  const target = await page.locator(`.markdown-body [data-line="${line}"]`).last().boundingBox();
  if (!number || !target) return false;
  const center = number.y + number.height / 2;
  return center >= target.y && center <= target.y + target.height;
}

describe("削除された行", () => {
  test("元の位置に出る", async () => {
    expect(await deleted().count()).toBe(7);
    expect(await isAbove("削除する先頭の行", "題名")).toBe(true);
    expect(await isAbove("書き換える前の文", "書き換えた後の文です。")).toBe(true);
    expect(await isAbove("消す項目", "項目3")).toBe(true);
    expect(await isAbove("消す番号", "三")).toBe(true);
    expect(await isAbove("消す行", "a")).toBe(true);
    expect(await isAbove("const removed", "const c = 3;")).toBe(true);
    expect((await deleted().last().textContent())?.trim()).toBe("削除する末尾の行。");
    expect(await page.locator(".markdown-body li.mdecho-deleted").count()).toBe(2);
    expect(await page.locator(".markdown-body tr.mdecho-deleted").count()).toBe(1);
  });

  test("コードのコピーには混ざらず、行番号は本文とずれない", async () => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: "コードをコピー" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "const a = 1;\nconst c = 3;",
    );
    for (const line of [1, 3, 6, 10, 14, 18, 21, 23]) {
      expect({ line, aligned: await isAligned(line) }).toEqual({ line, aligned: true });
    }
  });

  test("コメントの対象にならない", async () => {
    for (const text of ["削除する先頭の行", "消す項目", "消す行", "const removed"]) {
      await deleted().filter({ hasText: text }).dblclick();
      expect(await editor().count()).toBe(0);
    }
  });

  test("隠せて、リロードしても保たれる。行番号は変わらない", async () => {
    const toggle = page.getByRole("checkbox", { name: "削除行を表示" });
    const numbers = await lineNumbers();
    await toggle.click();
    expect(await deleted().first().isVisible()).toBe(false);
    expect(await lineNumbers()).toEqual(numbers);
    expect(await isAligned(23)).toBe(true);

    await page.reload();
    await page.locator(".mdecho-line-number").first().waitFor();
    expect(await toggle.isChecked()).toBe(false);
    expect(await deleted().first().isVisible()).toBe(false);

    await toggle.click();
    expect(await deleted().first().isVisible()).toBe(true);
    expect(await isAligned(23)).toBe(true);
  });
});
