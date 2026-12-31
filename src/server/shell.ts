import type { ClipboardConfig, LinkConfig } from "../config/defaults.ts";
import type { DeletedBlock, FileChange } from "../git/changed-lines.ts";
import { buildThemeBootScript, type ThemeConfig } from "../styles/theme.ts";

export interface ShellSettings {
  font: { body: string[]; code: string[] };
  /** 設定ファイルに書かれている改行の設定(設定モーダルが編集する対象) */
  lineBreak: { splitSentences: boolean; singleNewline: boolean };
  /**
   * CLIフラグで固定されている改行の設定。ここにある項目は設定ファイルより優先されるため、
   * 保存してもこの起動中の表示は変わらない(モーダルでその旨を伝えるために渡す)。
   */
  lineBreakOverride: Partial<{ splitSentences: boolean; singleNewline: boolean }>;
  /** 本文の幅・文字サイズ・行間 */
  layout: { contentWidth: number; fontSize: number; lineHeight: number };
  /**
   * 配色。色の上書き(light/dark)もそのまま渡すのは、設定モーダルやツールバーからの
   * 保存でクライアントがこれを送り返す必要があるため(送り返さないと、サーバー側の
   * 保持している設定から色が消えてしまう)。
   */
  theme: ThemeConfig;
  /** 相対リンク・画像の基準の決め方 */
  link: LinkConfig;
  /** コメントをコピーするときの書き方 */
  clipboard: ClipboardConfig;
  /** 設定モーダルからの保存先(表示用) */
  configFile: string;
  /** UIから保存できるか。JSONC/JSON以外の設定ファイルを使っている場合はfalse */
  editable: boolean;
}

/** ファイル一覧に出す、`-f`や位置引数で指定されたファイル */
export interface ShellEntry {
  /** このファイルを開くURLのパス */
  url: string;
  /** ResolvedDoc.relPathと同じ形式のパス。表示中のファイルとの突き合わせに使う */
  relPath: string;
  /** 指定されたときの表記そのまま。一覧の表示とクリップボードの並び順に使う */
  filePath: string;
  /** ファイルの内容のハッシュ。変わったら「見た」チェックを外す。読めなければ空文字 */
  hash: string;
  /** `--git`のbaseからの変わり方。`--git`でないときや差分を取れないときは省略する */
  change?: FileChange;
}

/** 変更後のファイルでの行範囲(1始まり、両端を含む) */
export interface ChangedLineRange {
  start: number;
  end: number;
}

/**
 * HTMLを開いたとき、iframeがHTML本体を読みに来るURLに付けるクエリ。
 * これが無いリクエストにはmdechoの画面(シェル)を返す。
 */
export const HTML_FRAME_QUERY = "mdecho-frame";

/** markdown: サーバーでレンダリングした本文を表示する。html: iframeにHTMLそのものを表示する */
export type DocKind = "markdown" | "html";

export interface ShellData {
  kind: DocKind;
  /**
   * HTMLのとき、iframeに読み込ませるURL。ファイルの本来のパスに置くことで、HTML中の相対パスが
   * 正しく解決される(エントリは`/`でも開けるが、そこを基準にすると`./style.css`が`/style.css`になる)。
   */
  frameSrc?: string;
  title: string;
  bodyHtml: string;
  /** Markdownの原文。クライアントがリロードをまたいでコメントの行番号を付け替えるのに使う */
  source: string;
  /** 表示した時点のファイルの内容のハッシュ。チェックの書き込みで、外で変わっていないかを確かめる */
  sourceHash: string;
  /** `-f`に渡したパスと同じ書き方で表した、表示中ファイルのパス(クリップボード用) */
  filePath: string;
  /** Markdownのあるディレクトリを起点にした、表示中ファイルの相対パス */
  relPath: string;
  /** 指定されたファイルの一覧。先頭がURLの`/`で開くファイル */
  entries: ShellEntry[];
  settings: ShellSettings;
  /** `--git`のbaseから追加・変更された行。`--git`でなければ省略する */
  changedLines?: ChangedLineRange[];
  /** `--git`のbaseから削除された行。changedLinesと同じく省略しうる */
  deletions?: DeletedBlock[];
  /** 表示中のファイルの`--git`のbaseからの変わり方。changedLinesと同じく省略しうる */
  change?: FileChange;
  /** `--read`で起動したときtrue。画面で切り替えるまでは読み取りモードで開く */
  readMode?: boolean;
  /** <head>の末尾に差し込む追加CSS(ユーザー設定のフォント指定など)。空なら注入しない */
  headCss?: string;
}

const DATA_SCRIPT_PATTERN = /(<script id="mdecho-data"[^>]*>)([\s\S]*?)(<\/script>)/;
const TITLE_TAG_PATTERN = /(<title>)([\s\S]*?)(<\/title>)/;
// バンドル済みJSの中にも"</head>"という文字列が現れうるが、それはbody末尾のscript内なので
// 文書本来の</head>より必ず後ろにある。replaceは最初の1件だけを置換するため衝突しない。
const HEAD_CLOSE_PATTERN = /<\/head>/;

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function toInlineJson(value: unknown): string {
  // JSON中に"</script>"相当の文字列(bodyHtmlやコメント本文の<script>タグ言及など)が
  // 含まれていても、埋め込み先の<script>タグを早期に閉じてしまわないようにする。
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

/**
 * ビルド済みのdist/client/index.html(clientTemplate)に、リクエストごとの初期データと
 * タイトルを注入する。`id="mdecho-data"`のプレースホルダーscript要素と<title>要素を
 * 属性/タグ名をアンカーにした正規表現で置換する。
 */
export function renderShell(clientTemplate: string, data: ShellData): string {
  const {
    kind,
    frameSrc,
    title,
    bodyHtml,
    source,
    sourceHash,
    filePath,
    relPath,
    entries,
    settings,
    changedLines,
    deletions,
    change,
    readMode,
    headCss,
  } = data;
  const withData = clientTemplate.replace(
    DATA_SCRIPT_PATTERN,
    (_match, open: string, _oldContent: string, close: string) =>
      `${open}${toInlineJson({ kind, frameSrc, title, bodyHtml, source, sourceHash, filePath, relPath, entries, settings, changedLines, deletions, change, readMode })}${close}`,
  );
  const withTitle = withData.replace(
    TITLE_TAG_PATTERN,
    (_match, open: string, _oldContent: string, close: string) =>
      `${open}${escapeHtml(title)}${close}`,
  );

  // styles.cssは<head>のこれより前に置かれるため、同じ詳細度の後勝ちで上書きできる。
  const trimmedCss = headCss?.trim();
  const styleTag = trimmedCss ? `<style id="mdecho-config-style">\n${trimmedCss}\n</style>` : "";
  // 最初の描画より前にhtml要素へ解決済みの配色を書く。Reactのバンドルの中でやると、
  // ダークで開いたときに一瞬ライトの画面が見えてしまう。
  const bootScript = `<script id="mdecho-theme-boot">${buildThemeBootScript(settings.theme.mode)}</script>`;
  return withTitle.replace(HEAD_CLOSE_PATTERN, () => `${styleTag}${bootScript}</head>`);
}

/**
 * リンク先のファイルが無かったときのページ。
 * クライアントのバンドルを読まない最小限のHTMLにして、エントリのファイルへ戻る導線だけ置く。
 */
export function renderNotFoundPage(requestPath: string, entryRelPath: string): string {
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>404 - mdecho</title>
<style>
body { margin: 0; display: grid; place-items: center; min-height: 100vh;
  font-family: system-ui, sans-serif; line-height: 1.8; color: #1f2937; background: #ffffff; }
main { padding: 2rem; max-width: 40rem; }
h1 { margin: 0 0 1rem; font-size: 1.5rem; }
code { background: #f3f4f6; border-radius: 0.25rem; padding: 0.1em 0.4em; }
a { color: #2563eb; }
@media (prefers-color-scheme: dark) {
  body { color: #e5e7eb; background: #1f2937; }
  code { background: #374151; }
  a { color: #93c5fd; }
}
</style>
</head>
<body>
<main>
<h1>ファイルが見つかりません</h1>
<p><code>${escapeHtml(requestPath)}</code> を表示できませんでした。</p>
<p>mdechoが開けるのは、指定したMarkdownと同じディレクトリ(gitリポジトリならそのリポジトリ)の中にあるファイルだけです。</p>
<p><a href="/">${escapeHtml(entryRelPath)} に戻る</a></p>
</main>
</body>
</html>
`;
}
