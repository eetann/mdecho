/**
 * examples/の本文を、ライトとダークの両方で全長のスクリーンショットに残す。
 * デザインを変える前後で撮っておき、読みやすさの差を目で見比べるのに使う。
 *
 * 使い方: bun run e2e/capture.ts <出力先のディレクトリ>
 * MDECHO_E2E_CSSを指定すると、そのCSSを当てた状態で撮る(harness.tsと同じ)。
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { openMarkdown } from "./harness.ts";

const EXAMPLES = [
  "sample",
  "block-rhythm",
  "line-height",
  "list-nesting",
  "table-zebra",
  "text-autospace",
  "theme",
  "wide-table",
  "word-break",
];

const outDir = process.argv[2];
if (!outDir) {
  console.error("出力先のディレクトリを指定してください(例: bun run e2e/capture.ts .mywork/shots)");
  process.exit(1);
}
await mkdir(outDir, { recursive: true });

const files = EXAMPLES.map((name) => join(import.meta.dir, "..", "examples", `${name}.md`));
const { page, url, close } = await openMarkdown(files);
try {
  const context = page.context();
  // ページごとに独立しているので、3枚ずつ並べて撮る
  const queue = EXAMPLES.flatMap((name) =>
    (["light", "dark"] as const).map((theme) => ({ name, theme })),
  );
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const tab = await context.newPage();
      await tab.emulateMedia({ colorScheme: job.theme });
      await tab.goto(new URL(`examples/${job.name}.md`, url).href);
      await tab.locator(".mdecho-line-number").first().waitFor();
      await tab
        .locator(".mdecho-mermaid:not([data-mdecho-mermaid-rendered])")
        .waitFor({ state: "detached" });
      await tab.screenshot({ path: join(outDir, `${job.name}-${job.theme}.png`), fullPage: true });
      await tab.close();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  console.log(`${EXAMPLES.length * 2}枚を${outDir}に保存しました`);
} finally {
  await close();
}
