import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { startServer, type StartServerResult } from "../src/server/start.ts";

export const FIXTURE = join(import.meta.dir, "fixtures", "readability.md");

/**
 * 検査するページに追加で当てるCSS。デザインの案を、styles.cssへ取り込む前に同じ検査へ通すのに使う。
 * 例: MDECHO_E2E_CSS=path/to/mock.css bun run test:e2e
 */
const EXTRA_CSS_PATH = process.env.MDECHO_E2E_CSS;

export interface Harness {
  page: Page;
  url: string;
  close: () => Promise<void>;
}

export interface OpenOptions {
  cwd?: string;
  gitBase?: string;
  /** 画面が描き終わったとみなす要素 */
  ready?: string;
}

/** 既定の設定でサーバーを立て、先頭のファイルを開いたページを返す(ユーザーの設定ファイルは読まない) */
export async function openMarkdown(
  files: string[],
  { ready = ".mdecho-line-number", ...options }: OpenOptions = {},
): Promise<Harness> {
  let server: StartServerResult | undefined;
  let browser: Browser | undefined;
  const close = async () => {
    await browser?.close();
    await server?.close();
  };
  try {
    const extraCss = EXTRA_CSS_PATH ? await readFile(EXTRA_CSS_PATH, "utf-8") : "";
    server = await startServer(files, {
      ...options,
      configFile: join(import.meta.dir, "unused.json"),
    });
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    // ライブリロードに繋がなければ、サーバーがタブの有無を見て自分から終了することもない
    await context.route("**/events*", (route) => route.abort());
    if (extraCss) {
      await context.route(`${server.url}**`, async (route) => {
        if (route.request().resourceType() !== "document") return route.fallback();
        const response = await route.fetch();
        const html = await response.text();
        await route.fulfill({
          response,
          // バンドルの中にも</head>があるが、最初に現れるのが文書本来のもの(src/server/shell.ts)
          body: html.replace("</head>", () => `<style>${extraCss}</style></head>`),
        });
      });
    }
    await page.goto(server.url);
    await page.locator(ready).first().waitFor();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    return { page, url: server.url, close };
  } catch (error) {
    await close();
    throw error;
  }
}
