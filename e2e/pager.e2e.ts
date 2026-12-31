/**
 * 本文の下の、前後のファイルへの移動の検査。
 * 実行には`bun run build`と`bunx playwright install chromium`が要る。
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Harness, openMarkdown } from "./harness.ts";

let dir: string;
let harness: Harness;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "mdecho-pager-"));
  const files = ["a.md", "b.md", "c.md"].map((name) => join(dir, name));
  await Promise.all(files.map((file) => writeFile(file, `# ${file}\n\n本文です。\n`)));
  harness = await openMarkdown(files, { cwd: dir });
  harness.page.setDefaultTimeout(5_000);
}, 60_000);

afterAll(async () => {
  await harness?.close();
  if (dir) await rm(dir, { recursive: true });
});

describe("前後のファイルへの移動", () => {
  test("本文の下のリンクで隣へ移り、端の側は出さない", async () => {
    const { page } = harness;
    const pager = page.locator(".mdecho-file-pager");
    const previous = pager.locator('a[rel="prev"]');
    const next = pager.locator('a[rel="next"]');
    const current = page.locator('.mdecho-file-list a[aria-current="page"]');

    expect(await previous.count()).toBe(0);
    const body = await page.locator(".markdown-body").boundingBox();
    const box = await pager.boundingBox();
    expect(box?.y ?? 0).toBeGreaterThanOrEqual((body?.y ?? 0) + (body?.height ?? 0));

    await next.click();
    await previous.waitFor();
    expect(await current.textContent()).toBe("b.md");

    await next.click();
    await page.locator('.mdecho-file-list a[aria-current="page"]', { hasText: "c.md" }).waitFor();
    expect(await next.count()).toBe(0);
    await previous.click();
    await next.waitFor();
    expect(await current.textContent()).toBe("b.md");
  });
});
