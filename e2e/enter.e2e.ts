/**
 * Enterが、フォーカスのあるリンクやボタンと、カーソル行のコメントのどちらに効くかの検査。
 * 実行には`bun run build`と`bunx playwright install chromium`が要る。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import { type Harness, openMarkdown } from "./harness.ts";

const SOURCE = `# 題名

[末尾へ](#末尾) のリンクがある段落です。

後ろの段落です。

| 項目 | 値 |
| --- | --- |
| a | 1 |

## 末尾

終わりの段落です。
`;

let dir: string;
let harness: Harness;
let page: Page;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "mdecho-enter-"));
  const files = [join(dir, "a.md"), join(dir, "b.md")];
  await writeFile(files[0]!, SOURCE);
  await writeFile(files[1]!, "# 二つ目\n");
  harness = await openMarkdown(files, { cwd: dir });
  page = harness.page;
  page.setDefaultTimeout(3_000);
}, 60_000);

afterAll(async () => {
  await harness?.close();
  if (dir) await rm(dir, { recursive: true });
});

const textarea = () => page.locator(".mdecho-comment-editor textarea");
const fileLink = () => page.locator(".mdecho-file-list a", { hasText: "b.md" });
const bodyLink = () => page.getByRole("link", { name: "末尾へ" });

beforeEach(async () => {
  await page.goto(harness.url);
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(harness.url);
  await page.locator(".mdecho-line-number").first().waitFor();
});

describe("Enter", () => {
  test("ファイル一覧のリンクにフォーカスしていれば、そのファイルへ移動する", async () => {
    await fileLink().focus();
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "二つ目" }).waitFor();
    expect(await textarea().count()).toBe(0);
  });

  test("本文のリンクにフォーカスしていれば、リンク先へ移動する", async () => {
    await bodyLink().focus();
    await page.keyboard.press("Enter");
    await page.waitForURL(/#/);
    expect(await textarea().count()).toBe(0);
  });

  test("ボタンにフォーカスしていれば、ボタンが押される", async () => {
    await page.getByRole("button", { name: "テーブルを拡大表示" }).focus();
    await page.keyboard.press("Enter");
    await page.locator(".mdecho-table-modal").waitFor();
    expect(await textarea().count()).toBe(0);
  });

  test("本文の行を選んで押すと、コメントが開く", async () => {
    await page.getByText("後ろの段落です。").click();
    await page.keyboard.press("Enter");
    await textarea().waitFor();
  });

  test("リンクをクリックした後でも、j/kで行を移せばコメントが開く", async () => {
    await bodyLink().click();
    await page.keyboard.press("j");
    await page.keyboard.press("Enter");
    await textarea().waitFor();
  });

  test("表を拡大した後に押すと、表の行にコメントが開く", async () => {
    await page.getByRole("button", { name: "テーブルを拡大表示" }).click();
    await page.locator(".mdecho-table-modal").waitFor();
    await page.keyboard.press("Enter");
    await page.locator(".mdecho-table-modal .mdecho-comment-editor textarea").waitFor();
  });
});
