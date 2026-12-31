import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { cli, define, isArgsValidationError, isCommandNotFoundError } from "gunshi";
import { renderHeader } from "gunshi/renderer";
import { AGENT_HINT } from "./agent-hint.ts";
import { docsCommand } from "./cli/docs-command.ts";
import { expandPaths, listRepoDocs } from "./cli/expand-paths.ts";
import { fontLsCommand } from "./cli/font-command.ts";
import { protectOptionValues } from "./cli/protect-option-values.ts";
import { SORT_ORDERS, sortFiles } from "./cli/sort-files.ts";
import { loadMdechoConfig } from "./config/load.ts";
import { defaultConfigFile } from "./config/save.ts";
import { listChangedDocs } from "./git/changed-docs.ts";
import { PACKAGE_ROOT } from "./package-root.ts";
import { startServer } from "./server/start.ts";
import { openBrowser } from "./system/open-browser.ts";

const command = define({
  name: "mdecho",
  description: "AIが生成したMarkdownを、人間がレビューしやすくするためのCLIツール",
  examples: `# 基本的な使い方
$ mdecho -f review.md

# リポジトリのMarkdownとHTMLをすべて開く
$ mdecho

# 複数のファイルを1つのタブで切り替えながら読む
$ mdecho docs/*.md
$ mdecho -f plan.md -f review.md

# ディレクトリやglobでまとめて指定する(globは引用符で囲む)
$ mdecho -f docs
$ mdecho -f "docs/**/*.md"

# AIがたった今書いた(未コミットの)MarkdownとHTMLをまとめて読む。@はgitのHEADの別名
$ mdecho --git @

# PRで変更されたMarkdownとHTMLをまとめて読む(mainとのmerge-baseから比べる)
$ gh pr checkout 123 && mdecho --git main

# コメントを書かずに読むだけ(ダブルクリックで単語を選んでコピーできる)
$ mdecho -f runbook.md --read

# 更新日時の新しい順に並べる(既定は指定した順)
$ mdecho docs/*.md --sort mtime

# ブラウザを自動で開かない
$ mdecho -f review.md --no-open

# 句点ごとの改行をやめる(設定ファイルでも指定できる)
$ mdecho -f review.md --no-split-sentences

# ${AGENT_HINT}
$ mdecho docs list`,
  args: {
    file: {
      type: "string",
      short: "f",
      multiple: true,
      description:
        "表示するファイル・ディレクトリ・glob(複数回指定できる)。ディレクトリとglobはMarkdownとHTMLだけを開く。-fも位置引数も--gitも無ければ、リポジトリのMarkdownとHTMLをすべて開く",
    },
    files: {
      type: "positional",
      multiple: true,
      description: "表示するファイル・ディレクトリ・glob。-fと併用でき、-fの後ろに並ぶ",
    },
    git: {
      type: "string",
      description:
        "<base>とHEADのmerge-baseから作業ツリーまでに変更・追加されたMarkdownとHTMLを開く(untrackedも含む)。未コミットの変更だけなら@、PRならmainのように指定する",
    },
    sort: {
      type: "enum",
      choices: SORT_ORDERS,
      default: "args",
      description:
        "ファイル一覧の並び順。argsは指定した順(ディレクトリ・globの中はパス順、引数なしはREADMEが先頭)、pathはすべてをパス順、mtimeは起動時点の更新日時が新しい順",
    },
    read: {
      type: "boolean",
      description:
        "読み取りモードで開く。ダブルクリックやEnterでコメントを書き始めなくなり、単語を選んでコピーできる(画面のボタンやrキーで切り替えられる)",
    },
    open: {
      type: "boolean",
      default: true,
      negatable: true,
      description: "起動後にブラウザを自動で開く(--no-openで無効化)",
    },
    splitSentences: {
      type: "boolean",
      negatable: true,
      toKebab: true,
      description:
        "句点(。)ごとに表示上の改行を入れる(既定: 有効。設定ファイルのlineBreak.splitSentencesより優先)",
    },
    singleNewline: {
      type: "boolean",
      negatable: true,
      toKebab: true,
      description:
        "単一改行(Enterキー1回)をそのまま表示上の改行にする(既定: 有効。設定ファイルのlineBreak.singleNewlineより優先)",
    },
  },
  run: async (ctx) => {
    const {
      file = [],
      files = [],
      git,
      sort,
      read,
      open,
      splitSentences,
      singleNewline,
    } = ctx.values;
    const paths = [...file, ...files];
    const { filePaths, unmatched } = await expandPaths(paths);
    if (unmatched.length > 0) {
      for (const path of unmatched) {
        console.error(`表示するファイルが見つかりません: ${path}`);
      }
      console.error(AGENT_HINT);
      process.exit(1);
    }

    if (git !== undefined) {
      let changed: string[];
      try {
        changed = await listChangedDocs(git);
      } catch (error) {
        console.error(`git差分を取得できません: ${(error as Error).message}`);
        process.exit(1);
      }
      if (changed.length === 0) {
        console.error(`${git}からの差分に変更されたMarkdownもHTMLもありません`);
        process.exit(1);
      }
      // -fや位置引数と併用されたときに同じファイルが2回並ばないようにする。
      const seen = new Set(filePaths.map((path) => resolve(path)));
      filePaths.push(...changed.filter((path) => !seen.has(resolve(path))));
    }

    if (paths.length === 0 && git === undefined) {
      let docs: string[] | undefined;
      try {
        docs = await listRepoDocs();
      } catch (error) {
        console.error(`リポジトリのファイルを取得できません: ${(error as Error).message}`);
        process.exit(1);
      }
      if (docs === undefined || docs.length === 0) {
        console.error(
          docs === undefined
            ? "gitリポジトリの外では、表示するファイルを指定してください(例: mdecho -f review.md)"
            : "リポジトリにMarkdownもHTMLもありません",
        );
        console.error(AGENT_HINT);
        process.exit(1);
      }
      filePaths.push(...docs);
    }

    const sortedPaths = await sortFiles(filePaths, sort);

    const loaded = await loadMdechoConfig();
    const { config } = loaded;
    // 設定ファイルがまだ無い場合も、モーダルから保存できるよう既定の保存先を渡す。
    const configFile = loaded.configFile ?? defaultConfigFile();
    if (loaded.configFile) {
      console.log(`Loaded config from ${loaded.configFile}`);
    }

    const { url, close } = await startServer(sortedPaths, {
      onAllTabsClosed: () => {
        console.log("すべてのタブが閉じられたため終了します");
        process.exit(0);
      },
      config,
      // 未指定の項目はundefinedのまま渡し、設定ファイルの値を使わせる。
      lineBreakOverride: { splitSentences, singleNewline },
      configFile,
      gitBase: git,
      readMode: read,
    });
    console.log(`Listening on ${url}`);

    if (open) {
      await openBrowser(url);
    }

    const shutdown = async () => {
      await close();
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  },
});

// bumppが書き換えるのはpackage.jsonだけなので、バージョンはそこから読む。
const { version } = JSON.parse(await readFile(join(PACKAGE_ROOT, "package.json"), "utf-8")) as {
  version: string;
};

const subCommands = { docs: docsCommand, "font-ls": fontLsCommand };

try {
  await cli(protectOptionValues(process.argv.slice(2), Object.keys(subCommands)), command, {
    name: "mdecho",
    version,
    description: "AIが生成したMarkdownを、人間がレビューしやすくするためのCLIツール",
    subCommands,
    // font-lsの出力はgrepなどに流す前提なので、ヘッダーでstdoutを汚さない。
    // 引数が間違っているときは、エラーメッセージだけを出す。
    renderHeader: async (ctx) =>
      ctx.name === fontLsCommand.name || ctx.validationError ? "" : await renderHeader(ctx),
    fallbackToEntry: true,
  });
} catch (error) {
  // gunshiは引数の間違いを表示したあとで同じエラーを投げ直すので、
  // ここで受けてスタックトレースを出さないようにする。
  const isArgumentError =
    error instanceof AggregateError &&
    error.errors.every((e) => isArgsValidationError(e) || isCommandNotFoundError(e));
  if (!isArgumentError) throw error;
  process.exitCode = 1;
}
