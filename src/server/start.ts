import { type HttpBindings, serve, type ServerType } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { watch } from "chokidar";
import { Hono } from "hono";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { AGENT_HINT_TROUBLESHOOTING } from "../agent-hint.ts";
import { DEFAULT_CONFIG, type LineBreakConfig, type MdechoConfig } from "../config/defaults.ts";
import { normalizeConfig, resolveLineBreak } from "../config/load.ts";
import { defaultConfigFile, isWritableConfigFile, saveConfig } from "../config/save.ts";
import { diffFile, type FileChange, type FileDiff } from "../git/changed-lines.ts";
import { annotateHtmlLines, extractHtmlTitle } from "../html/annotate-lines.ts";
import { extractTitle, renderCommentMarkdown, renderMarkdown } from "../markdown/render.ts";
import { toggleTaskMarker } from "../markdown/toggle-task.ts";
import { PACKAGE_ROOT } from "../package-root.ts";
import { buildFontCss } from "../styles/font.ts";
import { buildLayoutCss } from "../styles/layout.ts";
import { buildThemeCss } from "../styles/theme.ts";
import { listSystemFonts } from "../system/fonts.ts";
import { csrfGuard } from "./csrf.ts";
import {
  createDocSpace,
  type ResolvedDoc,
  isHtmlPath,
  isMarkdownPath,
  isRealPathWithinDir,
  resolveDoc,
  resolveLinkUrl,
  toUrlPath,
} from "./doc-path.ts";
import { hostGuard } from "./host-guard.ts";
import { createLiveReloadHub } from "./live-reload.ts";
import { HTML_FRAME_QUERY, type ShellEntry, renderNotFoundPage, renderShell } from "./shell.ts";
import { resolveServableAsset, STATIC_ASSET_HEADERS } from "./static-asset.ts";

/** ページを返した時点の内容かを、書き込みの前に確かめるためのハッシュ */
function hashOf(content: Buffer): string {
  return createHash("sha1").update(content).digest("hex");
}

/** 行範囲を除いた、一覧やバナーに出す分だけの要約 */
function toChange({ status, added, deleted }: FileDiff): FileChange {
  return { status, added, deleted };
}

const CLIENT_TEMPLATE_PATH = join(PACKAGE_ROOT, "dist", "client", "index.html");

/** 設定から組み立てる、<head>の末尾に差し込むCSS。styles.cssの既定値を上書きする。 */
function buildHeadCss(config: MdechoConfig): string {
  return [buildFontCss(config.font), buildLayoutCss(config.layout), buildThemeCss(config.theme)]
    .filter((css) => css.length > 0)
    .join("\n");
}

export interface StartServerResult {
  server: ServerType;
  url: string;
  close: () => Promise<void>;
}

export interface StartServerOptions {
  /** ブラウザの全タブが閉じられ、サーバーを閉じ終えた後に呼ばれる */
  onAllTabsClosed?: () => void;
  /** グローバル設定(~/.config/mdecho/config.jsonc)の内容 */
  config?: MdechoConfig;
  /**
   * CLIフラグによる改行設定の上書き。指定した項目は設定ファイルより優先され、
   * 設定モーダルから保存してもこの起動中は変わらない。
   */
  lineBreakOverride?: Partial<LineBreakConfig>;
  /** 設定モーダルからの保存先。未指定なら既定の場所に作る */
  configFile?: string;
  /**
   * コマンドを実行したディレクトリ。未指定ならprocess.cwd()。
   * gitリポジトリの外のファイルを開いたとき、リンクの解決と配信範囲の基準になる
   */
  cwd?: string;
  /** `--git`に渡されたbase。指定されていれば、表示するファイルの変更行をガターに示す */
  gitBase?: string;
  /** `--read`が指定されたか。画面で切り替えるまでは読み取りモードで開く */
  readMode?: boolean;
}

/** filePathsは`-f`や位置引数で渡されたファイル。先頭がURLの`/`で開くファイルになる */
export async function startServer(
  filePaths: string[],
  options: StartServerOptions = {},
): Promise<StartServerResult> {
  const clientTemplate = await readFile(CLIENT_TEMPLATE_PATH, "utf-8").catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `dist/client/index.htmlが見つかりません。先に \`bun run build:client\` を実行してください (${message})\n${AGENT_HINT_TROUBLESHOOTING}`,
    );
  });

  const {
    onAllTabsClosed,
    config = DEFAULT_CONFIG,
    lineBreakOverride = {},
    configFile = defaultConfigFile(),
    cwd = process.cwd(),
    gitBase,
    readMode,
  } = options;
  // 設定モーダルからの保存で変わるため、リクエストごとではなく保存時に組み立て直す。
  let currentConfig = config;
  let headCss = buildHeadCss(currentConfig);
  const configEditable = isWritableConfigFile(configFile);

  // URLのパスとファイルの対応づけと、配信して良いファイルの範囲(docSpace.roots)。
  const docSpace = createDocSpace(filePaths, cwd);
  // 先頭のエントリは`/`へのリクエストと、見つからなかったときに戻る導線の行き先になる。
  const entryDoc = resolveDoc(docSpace, "/");
  if (!entryDoc) {
    throw new Error(
      `ファイルのパスを解決できません: ${filePaths.join(", ")}\n${AGENT_HINT_TROUBLESHOOTING}`,
    );
  }
  const entryAbsPaths = new Set(docSpace.entries.map((entry) => entry.absPath));
  // ファイル一覧に出す、指定されたファイル。
  const entryLinks = docSpace.entries.map((entry) => {
    const url = toUrlPath(entry.root, entry.absPath);
    return {
      absPath: entry.absPath,
      url,
      relPath: resolveDoc(docSpace, url)?.relPath ?? url.slice(1),
      filePath: entry.filePath,
    };
  });
  /**
   * 一覧の「見た」チェックを、ファイルが書き換わったら外すための内容のハッシュを添える。
   * AIが直したファイルだけ未読に戻したいので、ページを返すたびに読み直す。
   */
  const buildShellEntries = (): Promise<ShellEntry[]> =>
    Promise.all(
      entryLinks.map(async ({ absPath, ...link }) => {
        const [content, diff] = await Promise.all([
          readFile(absPath).catch(() => undefined),
          diffOf(absPath),
        ]);
        const hash = content === undefined ? "" : hashOf(content);
        return diff === undefined ? { ...link, hash } : { ...link, hash, change: toChange(diff) };
      }),
    );
  /**
   * `--git`のbaseからの差分。一覧に新規か変更かを出すため、ページを返すたびに取り直す。
   * リポジトリの外のファイルなど、差分を取れないときはundefinedにして印を付けないだけにする。
   */
  function diffOf(absPath: string): Promise<FileDiff | undefined> {
    if (gitBase === undefined) return Promise.resolve(undefined);
    return diffFile(gitBase, absPath).catch(() => undefined);
  }

  const liveReload = createLiveReloadHub({
    onIdle: () => {
      void close().then(() => onAllTabsClosed?.());
    },
    onWatchTargetsChange: (paths) => syncWatchTargets(paths),
  });

  const app = new Hono<{ Bindings: HttpBindings }>();

  // ローカルのファイルを読めて設定も書き換えられるため、他サイトからのリクエストは何よりも先に落とす。
  // hostGuardはDNS rebinding(GETも含む)、csrfGuardは別オリジンからの書き込みを防ぐ。
  app.use("*", hostGuard);
  app.use("*", csrfGuard);

  app.get("/events", (c) => {
    // タブごとに違うMarkdownを開けるため、そのタブが見ているファイルだけを監視対象にする。
    const doc = resolveDoc(docSpace, c.req.query("path") ?? "/");
    return liveReload.handleEvents(c, doc?.absPath ?? entryDoc.absPath);
  });

  app.get("/api/fonts", async (c) => {
    try {
      return c.json({ fonts: await listSystemFonts() });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.json({ message }, 500);
    }
  });

  app.post("/api/config", async (c) => {
    if (!configEditable) {
      return c.json({ message: `${configFile} はUIから保存できない形式です` }, 400);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.json({ message: `リクエストを解釈できません: ${message}` }, 400);
    }

    const warnings: string[] = [];
    const normalized = normalizeConfig(body, (warning) => warnings.push(warning));
    try {
      await saveConfig(configFile, normalized);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.json({ message: `設定の保存に失敗しました: ${message}` }, 500);
    }

    // 以降のページ読み込みで新しい設定が当たるようにする。
    // ただしlineBreakOverrideはCLIで明示された指定なので、保存後も優先し続ける。
    currentConfig = normalized;
    headCss = buildHeadCss(currentConfig);
    return c.json({
      font: normalized.font,
      lineBreak: normalized.lineBreak,
      layout: normalized.layout,
      theme: normalized.theme,
      link: normalized.link,
      clipboard: normalized.clipboard,
      warnings,
    });
  });

  app.post("/api/render-comment", async (c) => {
    let text: unknown;
    try {
      const body = await c.req.json<{ text?: unknown }>();
      text = body.text;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.text(`Failed to render comment: ${message}`, 400);
    }
    const html = await renderCommentMarkdown(typeof text === "string" ? text : "");
    return c.json({ html });
  });

  /** 画面に出して良いドキュメントならtrue */
  async function isViewableDoc(doc: ResolvedDoc): Promise<boolean> {
    // `-f`で渡されたファイル自体は拡張子に関わらず扱う(`-f notes.txt`のようなケース)。
    // ユーザーが明示的に指定したファイルなので、ディレクトリ外を指すsymlinkでも開く。
    if (entryAbsPaths.has(doc.absPath)) return true;
    if (!isMarkdownPath(doc.relPath) && !isHtmlPath(doc.relPath)) return false;
    // ディレクトリの中に置かれた、外を指すsymlink(`link.md -> /etc/passwd`)は
    // resolveDocの境界チェックを通り抜けるため、読む直前に実体で確かめ直す。
    return isRealPathWithinDir(doc.root.rootDir, doc.absPath);
  }

  // 同時に届いた書き込みがどちらもハッシュの確認を通らないよう、1件ずつ処理する。
  let taskQueue: Promise<unknown> = Promise.resolve();

  /** チェックリストの項目を切り替えて、元のファイルに書き込む */
  async function writeTask(
    doc: ResolvedDoc,
    line: number,
    checked: boolean,
    expectedHash: string,
  ): Promise<{ source: string; hash: string } | { status: 409 | 422; message: string }> {
    const content = await readFile(doc.absPath);
    if (hashOf(content) !== expectedHash) {
      return {
        status: 409,
        message: "表示した後にファイルが変わったため、書き込みませんでした。再読み込みしてください",
      };
    }
    let source: string;
    try {
      // UTF-8でないバイト列は書き戻すと壊れるので、読めた場合だけ書き換える。
      source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(content);
    } catch {
      return { status: 422, message: "UTF-8でないファイルは書き換えられません" };
    }
    const next = toggleTaskMarker(source, line, checked);
    if (next === undefined) {
      return { status: 422, message: `${line}行目にチェックリストの項目がありません` };
    }
    const nextContent = Buffer.from(next, "utf-8");
    await writeFile(doc.absPath, nextContent);
    return { source: next, hash: hashOf(nextContent) };
  }

  app.post("/api/task", async (c) => {
    let body: { path?: unknown; line?: unknown; checked?: unknown; hash?: unknown };
    try {
      body = (await c.req.json()) ?? {};
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.json({ message: `リクエストを解釈できません: ${message}` }, 400);
    }
    const { path, line, checked, hash } = body;
    if (
      typeof path !== "string" ||
      typeof line !== "number" ||
      !Number.isInteger(line) ||
      typeof checked !== "boolean" ||
      typeof hash !== "string"
    ) {
      return c.json({ message: "path、line、checked、hashを指定してください" }, 400);
    }
    const doc = resolveDoc(docSpace, path);
    if (!doc || isHtmlPath(doc.relPath) || !(await isViewableDoc(doc))) {
      return c.json({ message: "書き換えられるファイルではありません" }, 404);
    }

    const task = taskQueue.then(() => writeTask(doc, line, checked, hash));
    taskQueue = task.catch(() => undefined);
    try {
      const result = await task;
      if ("status" in result) {
        return c.json({ message: result.message }, result.status);
      }
      return c.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.json({ message: `ファイルを書き換えられません: ${message}` }, 500);
    }
  });

  // `./foo.md`のようなドキュメントへのリンクも、同じサーバーでレンダリングして返す。
  // 静的ファイル配信より前に置かないと、.mdがoctet-streamとしてダウンロードされてしまう。
  app.get("*", async (c, next) => {
    const doc = resolveDoc(docSpace, c.req.path);
    if (!doc) {
      return next();
    }
    const isHtml = isHtmlPath(doc.relPath);
    if (!(await isViewableDoc(doc))) {
      return next();
    }

    const content = await readFile(doc.absPath).catch(() => undefined);
    if (content === undefined) {
      return next();
    }
    const source = content.toString("utf-8");

    // HTMLはmdechoの画面(シェル)の中のiframeに表示する。iframeはこのURLに目印を付けて読みに来るので、
    // そのときだけHTML本体を返す。同じパスにしておくと、HTML中の相対パスがそのまま解決できる。
    if (isHtml && c.req.query(HTML_FRAME_QUERY) !== undefined) {
      c.header("Cache-Control", "no-store");
      return c.html(annotateHtmlLines(source));
    }

    try {
      const bodyHtml = isHtml
        ? ""
        : await renderMarkdown(
            source,
            resolveLineBreak(currentConfig.lineBreak, lineBreakOverride),
            {
              resolveRelativeUrl: (path, kind) =>
                resolveLinkUrl(doc.root, doc.absPath, path, {
                  mode: currentConfig.link.base,
                  kind,
                }),
            },
          );
      const diff = await diffOf(doc.absPath);
      const title =
        (isHtml ? extractHtmlTitle(source) : extractTitle(source)) ??
        basename(doc.absPath, extname(doc.absPath));
      const html = renderShell(clientTemplate, {
        kind: isHtml ? "html" : "markdown",
        frameSrc: isHtml ? `${toUrlPath(doc.root, doc.absPath)}?${HTML_FRAME_QUERY}=1` : undefined,
        title,
        bodyHtml,
        source,
        sourceHash: hashOf(content),
        filePath: doc.displayPath,
        relPath: doc.relPath,
        entries: await buildShellEntries(),
        changedLines: diff?.ranges,
        deletions: diff?.deletions,
        change: diff && toChange(diff),
        readMode,
        headCss,
        settings: {
          font: currentConfig.font,
          lineBreak: currentConfig.lineBreak,
          lineBreakOverride,
          layout: currentConfig.layout,
          theme: currentConfig.theme,
          link: currentConfig.link,
          clipboard: currentConfig.clipboard,
          configFile,
          editable: configEditable,
        },
      });
      return c.html(html);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.text(`Failed to render markdown: ${message}`, 500);
    }
  });

  // Markdown中の相対パス画像(![alt](./foo.png)など)を配信するため、
  // 配信範囲(docSpace.roots)の画像を静的ファイルとして公開する。
  // ただし丸ごと公開すると.envやid_rsaまで読めてしまうため、resolveServableAssetを通して
  // 画像の拡張子だけに絞り、symlinkでディレクトリ外へ出ていないかも確かめてから配信する。
  // ルートごとにURLの接頭辞が違うため、serveStaticにはURLではなく確かめ終えた実体のパスを渡す。
  app.use("*", async (c, next) => {
    const assetPath = await resolveServableAsset(docSpace, c.req.path);
    if (assetPath === undefined) {
      return next();
    }
    // c.body()を組み立てるより前に積んでおく必要があるため、serveStaticのonFoundではなくここで付ける。
    for (const [name, value] of Object.entries(STATIC_ASSET_HEADERS)) {
      c.header(name, value);
    }
    return serveStatic({ path: assetPath })(c, next);
  });

  app.all("*", (c) => c.html(renderNotFoundPage(c.req.path, entryDoc.relPath), 404));

  let closed = false;
  const watchedPaths = new Set<string>(entryAbsPaths);
  const watcher = watch([...entryAbsPaths], { ignoreInitial: true });
  watcher.on("change", (path) => liveReload.notifyChange(path));
  watcher.on("add", (path) => liveReload.notifyChange(path));
  watcher.on("error", (error) => {
    console.error("[mdecho] watch error:", error);
  });

  /** 開かれているタブが見ているファイルへ、監視対象を追従させる */
  const syncWatchTargets = (paths: Set<string>) => {
    if (closed) return;
    // エントリのファイルは、タブを開く前の変更も拾えるよう常に監視し続ける。
    const wanted = new Set([...paths, ...entryAbsPaths]);
    for (const path of watchedPaths) {
      if (wanted.has(path)) continue;
      watcher.unwatch(path);
      watchedPaths.delete(path);
    }
    for (const path of wanted) {
      if (watchedPaths.has(path)) continue;
      watcher.add(path);
      watchedPaths.add(path);
    }
  };

  const close = async () => {
    closed = true;
    await watcher.close();
    liveReload.closeAll();
    await new Promise<void>((res, rej) => {
      server.close((err) => (err ? rej(err) : res()));
      // close()は使用中の接続が終わるまで待つ。読まれずに残った画像のストリームなどで
      // いつまでも閉じないことがあるため、残っている接続はこちらから切る。
      if ("closeAllConnections" in server) server.closeAllConnections();
    });
  };

  const server = await new Promise<ServerType>((resolve) => {
    // 設定を書き換えるAPIを持つため、LANからは触れないようループバックだけで待ち受ける。
    // WSLでもWindows側のブラウザから127.0.0.1で到達できる。
    const s = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, () => resolve(s));
  });

  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { server, url: `http://localhost:${port}/`, close };
}
