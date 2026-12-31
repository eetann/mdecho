/**
 * チェックリストの切り替えの検査。
 * 実行には`bun run build`と`bunx playwright install chromium`が要る。
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import { type Harness, openMarkdown } from "./harness.ts";

const filler = Array.from({ length: 40 }, (_, i) => `段落${i + 1}です。`).join("\n\n");
const SOURCE = `# 題名

${filler}

- [ ] 親
  - [x] 子

1. [ ] 番号

- [ ] 空行あり

- [ ] 空行あり2

\`\`\`md
- [ ] コード
\`\`\`

${filler}
`;

let dir: string;
let file: string;
let harness: Harness;
let page: Page;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "mdecho-tasks-"));
  file = join(dir, "a.md");
  await writeFile(file, SOURCE);
  harness = await openMarkdown([file], { cwd: dir });
  page = harness.page;
  page.setDefaultTimeout(5_000);
}, 60_000);

afterAll(async () => {
  await harness?.close();
  if (dir) await rm(dir, { recursive: true });
});

const boxes = () => page.locator(".markdown-body li.task-list-item input");
const sourceLineOf = (text: string) => SOURCE.split("\n").indexOf(text) + 1;

/** 押して、書き込みの応答が返るまで待つ */
async function toggle(index: number): Promise<void> {
  const response = page.waitForResponse("**/api/task");
  await boxes().nth(index).click();
  await response;
}

describe("チェックリストの切り替え", () => {
  test("コードブロック以外の項目がすべて押せて、ファイルの該当行だけが変わる", async () => {
    expect(await boxes().count()).toBe(5);
    for (let i = 0; i < 5; i++) {
      expect(await boxes().nth(i).isEnabled()).toBe(true);
    }
    for (let i = 0; i < 5; i++) await toggle(i);
    expect(await readFile(file, "utf-8")).toBe(
      SOURCE.replace("- [ ] 親", "- [x] 親")
        .replace("- [x] 子", "- [ ] 子")
        .replace("1. [ ] 番号", "1. [x] 番号")
        .replace("- [ ] 空行あり\n", "- [x] 空行あり\n")
        .replace("- [ ] 空行あり2", "- [x] 空行あり2"),
    );
  });

  test("リロードしてもスクロール位置と、切り替えた行のコメントが残る", async () => {
    await writeFile(file, SOURCE);
    await page.reload();
    const line = sourceLineOf("1. [ ] 番号");
    const key = await page.evaluate((line) => {
      const value = {
        filePath: "a.md",
        comments: [[`${line}-${line}-0`, { startLine: line, endLine: line, text: "確認" }]],
        source: JSON.parse(document.getElementById("mdecho-data")!.textContent!).source,
      };
      sessionStorage.setItem("mdecho:comments:a.md", JSON.stringify(value));
      return "mdecho:comments:a.md";
    }, line);
    await page.reload();
    await boxes().nth(2).scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);

    await toggle(2);
    await page.reload();
    await boxes().nth(2).waitFor();

    expect(await boxes().nth(2).isChecked()).toBe(true);
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(5);
    const stored = await page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)!), key);
    expect(stored.comments).toHaveLength(1);
    expect(stored.outdated).toHaveLength(0);
  });

  test("外で変わった後に押すと、書き込まずに理由を出して元に戻す", async () => {
    await writeFile(file, SOURCE);
    await page.reload();
    const changed = `追記\n\n${SOURCE}`;
    await writeFile(file, changed);
    await toggle(0);
    await page.getByRole("alert").waitFor();
    expect(await boxes().nth(0).isChecked()).toBe(false);
    expect(await readFile(file, "utf-8")).toBe(changed);
  });
});
