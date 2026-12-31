import type { ClipboardConfig, LinkConfig } from "../../src/config/defaults.ts";
import type { ThemeConfig } from "../../src/styles/theme.ts";

export interface Comment {
  startLine: number;
  endLine: number;
  text: string;
  /** コメントを付けた時点の、その範囲の原文。outdatedになったときに元の文として見せる */
  originalText?: string;
}

export interface FontSettings {
  body: string[];
  code: string[];
}

/** src/config/load.tsのLineBreakConfigと対応する */
export interface LineBreakSettings {
  /** 句点(。)ごとに表示上の改行を入れる */
  splitSentences: boolean;
  /** 単一改行(Enterキー1回)をそのまま表示上の改行にする */
  singleNewline: boolean;
}

/** src/styles/layout.tsのLayoutConfigと対応する */
export interface LayoutSettings {
  /** 本文の最大幅(px)。画面がこれより広いときは左右に均等な余白が付く */
  contentWidth: number;
  /** 本文の文字サイズ(px)。見出しやコードはこれを基準にした比率で決まる */
  fontSize: number;
  /** 本文の行の高さ(文字サイズに対する倍率) */
  lineHeight: number;
}

/** src/styles/theme.tsのThemeConfigと対応する */
export type ThemeSettings = ThemeConfig;

/** src/config/defaults.tsのLinkConfigと対応する */
export type LinkSettings = LinkConfig;

/** src/config/defaults.tsのClipboardConfigと対応する */
export type ClipboardSettings = ClipboardConfig;

export interface MdechoSettings {
  font: FontSettings;
  /** 設定ファイルに書かれている改行の設定(モーダルが編集する対象) */
  lineBreak: LineBreakSettings;
  /**
   * CLIフラグで固定されている改行の設定。ここにある項目は設定ファイルより優先されるため、
   * 保存してもこの起動中の表示は変わらない。
   */
  lineBreakOverride: Partial<LineBreakSettings>;
  /** 本文の幅・文字サイズ・行間 */
  layout: LayoutSettings;
  /**
   * 配色。色の上書き(light/dark)も持つのは、保存のたびに設定をまるごと送り返す必要が
   * あるため。送らないとサーバー側が保持している設定から色が消えてしまう。
   */
  theme: ThemeSettings;
  /** 相対リンク・画像の基準の決め方 */
  link: LinkSettings;
  /** コメントをコピーするときの書き方 */
  clipboard: ClipboardSettings;
  /** 設定モーダルからの保存先(表示用) */
  configFile: string;
  /** UIから保存できるか。JSONC/JSON以外の設定ファイルを使っている場合はfalse */
  editable: boolean;
}

/** 指定されたファイル(src/server/shell.tsのShellEntryと対応する) */
export interface EntryFile {
  /** このファイルを開くURLのパス */
  url: string;
  /** relPathと同じ形式のパス。表示中のファイルとの突き合わせに使う */
  relPath: string;
  /** 指定されたときの表記そのまま。一覧の表示に使う */
  filePath: string;
  /** ファイルの内容のハッシュ。変わったら「見た」チェックを外す。読めなければ空文字 */
  hash: string;
  /** `--git`のbaseからの変わり方。`--git`でないときや差分を取れないときは無い */
  change?: FileChange;
}

/** 変更後のファイルでの行範囲(src/server/shell.tsのChangedLineRangeと対応する) */
export interface ChangedLineRange {
  start: number;
  end: number;
}

/** src/git/changed-lines.tsのDeletedBlockと対応する */
export interface DeletedBlock {
  /** 変更後のファイルで、この行の手前にあった。末尾の削除は行数+1 */
  line: number;
  lines: string[];
}

export interface MdechoInitialData {
  /** src/server/shell.tsのDocKindと対応する。markdown: 本文を表示、html: iframeにHTMLを表示 */
  kind: "markdown" | "html";
  /** HTMLのとき、iframeに読み込ませるURL(src/server/shell.tsのShellData.frameSrcと対応する) */
  frameSrc?: string;
  title: string;
  bodyHtml: string;
  /** Markdownの原文。リロードをまたいでコメントの行番号を付け替えるのに使う */
  source: string;
  /** 表示した時点のファイルの内容のハッシュ(src/server/shell.tsのShellData.sourceHashと対応する) */
  sourceHash: string;
  /** `-f`に渡したパスと同じ書き方で表した、表示中ファイルのパス(クリップボードに載る) */
  filePath: string;
  /** Markdownのあるディレクトリを起点にした、表示中ファイルの相対パス */
  relPath: string;
  /** 指定されたファイルの一覧。先頭がURLの`/`で開くファイル */
  entries: EntryFile[];
  settings: MdechoSettings;
  /** `--git`のbaseから追加・変更された行。`--git`でなければ無い */
  changedLines?: ChangedLineRange[];
  /** `--git`のbaseから削除された行。`--git`でなければ無い */
  deletions?: DeletedBlock[];
  /** 表示中のファイルの`--git`のbaseからの変わり方。`--git`でなければ無い */
  change?: FileChange;
  /** `--read`で起動したときtrue。指定が無ければ無い */
  readMode?: boolean;
}

/** GET /api/fonts のレスポンス(src/system/fonts.tsのSystemFontと対応する) */
export interface SystemFont {
  name: string;
  aliases: string[];
}

/** src/git/changed-lines.tsのFileChangeと対応する */
export interface FileChange {
  /** added: baseに無かった、modified: 中身が変わった、unchanged: 変わっていない */
  status: "added" | "modified" | "unchanged";
  /** 追加された行数(変更された行も追加として数える) */
  added: number;
  /** 削除された行数(変更された行も削除として数える) */
  deleted: number;
}
