/**
 * サイドバーと、変更箇所の移動・コピーの置き場所の検査。
 * 実行には`bun run build`と`bunx playwright install chromium`が要る。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import { type Harness, openMarkdown } from "./harness.ts";

const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 800, height: 900 };
const PHONE = { width: 390, height: 800 };

let dir: string;
let harness: Harness;
let page: Page;

beforeAll(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "mdecho-layout-")));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=e2e", "-c", "user.email=e2e@example.com", ...args], {
      cwd: dir,
    });
  const sections = Array.from(
    { length: 12 },
    (_, i) => `## 見出し${i + 1}\n\n本文${i + 1}です。\n`,
  );
  await writeFile(join(dir, "a.md"), `# 題名\n\n${sections.join("\n")}`);
  await writeFile(join(dir, "b.md"), "# もう1つ\n\n本文です。\n");
  await writeFile(join(dir, "c.html"), "<!doctype html><p>1つ目</p>\n<p>2つ目</p>\n");
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "init");
  sections[2] = "## 見出し3\n\n書き換えた本文です。\n";
  await writeFile(join(dir, "a.md"), `# 題名\n\n${sections.join("\n")}`);
  await writeFile(join(dir, "c.html"), "<!doctype html><p>1つ目</p>\n<p>書き換えた2つ目</p>\n");
  await writeFile(join(dir, "new.html"), "<!doctype html><p>新しい</p>\n");
  harness = await openMarkdown(
    ["a.md", "b.md", "c.html", "new.html"].map((name) => join(dir, name)),
    { cwd: dir, gitBase: "HEAD" },
  );
  page = harness.page;
  page.setDefaultTimeout(5_000);
}, 60_000);

afterAll(async () => {
  await harness?.close();
  if (dir) await rm(dir, { recursive: true });
});

async function open(viewport: { width: number; height: number }, path = ""): Promise<void> {
  await page.mouse.move(viewport.width - 5, 400);
  await page.setViewportSize(viewport);
  await page.goto(harness.url + path);
  await page.locator("#mdecho-copy-button").waitFor();
}

const panel = () => page.locator(".mdecho-sidebar-panel");
const bodyLeft = () =>
  page.locator(".markdown-body").evaluate((element) => element.getBoundingClientRect().left);

beforeEach(async () => {
  await open(WIDE);
  await page.evaluate(() => localStorage.clear());
  await open(WIDE);
});

const ACTIONS = [".mdecho-change-navigator", "#mdecho-copy-button"];

async function collapse(): Promise<void> {
  await page.getByRole("button", { name: "サイドバーを畳む" }).click();
  await panel().waitFor({ state: "hidden" });
}

describe("変更箇所の移動とコピー", () => {
  test("サイドバーが出ているときはその一番上にあり、上端のバーは出ない", async () => {
    await page.locator(".markdown-body h2").last().scrollIntoViewIfNeeded();
    const side = (await panel().boundingBox())!;
    for (const selector of ACTIONS) {
      const box = (await page.locator(selector).boundingBox())!;
      expect(box.y).toBeLessThan(100);
      expect(box.x).toBeGreaterThanOrEqual(side.x);
      expect(box.x + box.width).toBeLessThanOrEqual(side.x + side.width);
    }
    expect(await page.locator(".mdecho-toolbar").count()).toBe(0);
  });

  for (const [name, prepare] of Object.entries({
    狭い画面: () => open(NARROW),
    畳んだとき: collapse,
  })) {
    test(`サイドバーが出ていないときは、スクロールしても画面の右上に残る(${name})`, async () => {
      await prepare();
      await page.locator(".markdown-body h2").last().scrollIntoViewIfNeeded();
      for (const selector of ACTIONS) {
        const box = (await page.locator(selector).boundingBox())!;
        expect(box.y).toBeLessThan(48);
        expect(box.x).toBeGreaterThan(page.viewportSize()!.width / 2);
      }
    });
  }

  test("上端のバーでは、コピーのボタンの右端が本文の右端と揃う", async () => {
    await collapse();
    await page.setViewportSize({ width: 2400, height: 900 });
    const right = (selector: string) =>
      page.locator(selector).evaluate((element) => element.getBoundingClientRect().right);
    expect(await right("#mdecho-copy-button")).toBeCloseTo(await right(".markdown-body"), 0);
  });

  test("次の変更へ飛ぶと、変更した行が上端のバーに隠れずに見える", async () => {
    await open(NARROW);
    await page.getByRole("button", { name: "next change" }).click();
    const cursor = page.locator("[data-mdecho-cursor]");
    expect(await cursor.textContent()).toContain("書き換えた");
    expect(await cursor.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThan(
      48,
    );
  });
});

describe("--gitで開いたHTML", () => {
  for (const [path, summary] of [
    ["c.html", "+1 −1行・変更1か所"],
    ["new.html", "新規ファイル(1行)"],
  ] as const) {
    test(`本文と、変わり方の一行が出る(${path})`, async () => {
      await open(WIDE, path);
      await page.frameLocator(".mdecho-html-frame").locator("p").first().waitFor();
      expect(await page.locator(".mdecho-change-summary").textContent()).toBe(summary);
    });
  }
});

describe("HTMLのコメント列", () => {
  test("コメントの文字は、入力中も表示中も12px", async () => {
    const html = await openMarkdown([join(dir, "c.html")], {
      cwd: dir,
      ready: ".mdecho-html-frame",
    });
    try {
      html.page.setDefaultTimeout(5_000);
      const column = html.page.locator(".mdecho-html-comment-column");
      const fontSize = (selector: string) =>
        column.locator(selector).evaluate((element) => getComputedStyle(element).fontSize);
      await html.page.frameLocator(".mdecho-html-frame").locator("p").first().click();
      await html.page.keyboard.press("Enter");
      await column.locator("textarea").fill("確認");
      expect(await fontSize("textarea")).toBe("12px");
      await column.locator(".mdecho-comment-save").click();
      await column.locator(".mdecho-comment-view-body p").waitFor();
      expect(await fontSize(".mdecho-comment-view-body p")).toBe("12px");
    } finally {
      await html.close();
    }
  });
});

describe("広い画面のサイドバー", () => {
  test("境界のドラッグで幅が変わり、本文も動き、開き直しても残る", async () => {
    const before = (await panel().boundingBox())!;
    const leftBefore = await bodyLeft();
    await page.mouse.move(before.x + before.width, 400);
    await page.mouse.down();
    await page.mouse.move(before.x + before.width + 100, 420, { steps: 5 });
    await page.mouse.up();
    expect((await panel().boundingBox())!.width).toBeCloseTo(before.width + 100, 0);
    expect(await bodyLeft()).toBeGreaterThan(leftBefore);

    await open(WIDE, "b.md");
    expect((await panel().boundingBox())!.width).toBeCloseTo(before.width + 100, 0);

    await page.locator(".mdecho-sidebar-resizer").dblclick();
    expect((await panel().boundingBox())!.width).toBeCloseTo(before.width, 0);
  });

  test("HTMLの上でも境界をドラッグできる", async () => {
    const html = await openMarkdown(
      ["c.html", "b.md"].map((name) => join(dir, name)),
      { cwd: dir, gitBase: "HEAD", ready: ".mdecho-html-frame" },
    );
    try {
      const target = html.page.locator(".mdecho-sidebar-panel");
      const before = (await target.boundingBox())!;
      await html.page.mouse.move(before.x + before.width, 400);
      await html.page.mouse.down();
      await html.page.mouse.move(before.x + before.width + 80, 400, { steps: 5 });
      await html.page.mouse.up();
      await html.page.mouse.move(900, 400);
      expect((await target.boundingBox())!.width).toBeCloseTo(before.width + 80, 0);
    } finally {
      await html.close();
    }
  });

  test("ボタンで畳むと本文が広がり、左端へカーソルを寄せると重なって開く", async () => {
    await page.getByRole("button", { name: "サイドバーを畳む" }).click();
    await page.mouse.move(900, 400);
    await panel().waitFor({ state: "hidden" });
    const left = await bodyLeft();
    await page.mouse.move(2, 400);
    await panel().waitFor({ state: "visible" });
    expect(await bodyLeft()).toBe(left);
    await page.mouse.move(900, 400);
    await panel().waitFor({ state: "hidden" });
  });

  test("畳んだ直後でも、ボタンからカーソルを動かせばクリックなしで目次が開く", async () => {
    await collapse();
    await page.mouse.move(24, 300, { steps: 5 });
    await page.locator(".mdecho-toc").waitFor({ state: "visible" });
  });
});

describe("狭い画面のサイドバー", () => {
  for (const [name, viewport] of Object.entries({ NARROW, PHONE })) {
    test(`左端へカーソルを寄せると開き、離すと閉じる(${name})`, async () => {
      await open(viewport);
      expect(await panel().isVisible()).toBe(false);
      await page.mouse.move(2, 400);
      await panel().waitFor({ state: "visible" });
      await page.mouse.move(viewport.width - 5, 400);
      await panel().waitFor({ state: "hidden" });
    });

    test(`横にはみ出さない(${name})`, async () => {
      await open(viewport);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test("ボタンで開いたときはカーソルが離れても残り、Escで閉じる", async () => {
    // 時計を差し替えるので、ほかのテストに影響しないよう別に開く
    const phone = await openMarkdown([join(dir, "a.md")]);
    try {
      const target = phone.page.locator(".mdecho-sidebar-panel");
      await phone.page.clock.install();
      await phone.page.setViewportSize(PHONE);
      await phone.page.goto(phone.url);
      await phone.page.locator(".mdecho-toolbar .mdecho-sidebar-toggle").click();
      await target.waitFor({ state: "visible" });
      // いったんパネルに乗せないと、離れたことにならない
      await target.hover();
      await phone.page.mouse.move(PHONE.width - 5, 500);
      // カーソルが離れてから閉じるまでの猶予(HOVER_CLOSE_DELAY_MS)が過ぎるまで時計を進める
      await phone.page.clock.runFor(500);
      expect(await target.isVisible()).toBe(true);
      await phone.page.keyboard.press("Escape");
      await target.waitFor({ state: "hidden" });
    } finally {
      await phone.close();
    }
  });

  test("目次から見出しへ飛ぶと閉じる", async () => {
    await open(NARROW);
    await page.mouse.move(2, 400);
    await page.locator(".mdecho-toc-item", { hasText: "見出し9" }).click();
    await panel().waitFor({ state: "hidden" });
    const top = await page
      .locator(".markdown-body h2", { hasText: "見出し9" })
      .evaluate((element) => element.getBoundingClientRect().top);
    expect(top).toBeGreaterThanOrEqual(48);
    expect(top).toBeLessThan(NARROW.height);
  });
});
