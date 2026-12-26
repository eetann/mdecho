import { readdir, stat } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import picomatch from "picomatch";
import { isIgnoredDir, listRepoFiles } from "../git/list-docs.ts";
import {
  findGitRoot,
  isHtmlPath,
  isMarkdownPath,
  isRealPathWithinDir,
} from "../server/doc-path.ts";

const SKIPPED_DIRS = new Set([".git", "node_modules"]);

export interface ExpandedPaths {
  /** 表示するファイル。指定された順で、ディレクトリとglobの中はパス順 */
  filePaths: string[];
  /** 実在しない、または表示できるファイルが1つも無かった指定 */
  unmatched: string[];
}

/** dirの配下のファイルを、gitを使わずに集める。symlinkのディレクトリは辿らない */
async function walk(dir: string, prefix = ""): Promise<string[]> {
  // 権限の無いディレクトリがあっても、残りは開けるようにする。
  const dirents = await readdir(join(dir, prefix), { withFileTypes: true }).catch(() => []);
  const nested = await Promise.all(
    dirents.map((dirent) => {
      const path = join(prefix, dirent.name);
      if (!dirent.isDirectory()) return [path];
      return SKIPPED_DIRS.has(dirent.name) ? [] : walk(dir, path);
    }),
  );
  return nested.flat();
}

/**
 * dirの配下のMarkdownとHTMLを、dirからの相対パス("/"区切り)で返す。
 * リポジトリの中ならgitignoreされたものを除く。ただしdir自身がignoreされているときは、
 * それを承知で指定したとみなしてすべて返す。
 */
async function listDocsIn(dir: string): Promise<string[]> {
  const gitRoot = findGitRoot(dir);
  const files =
    gitRoot !== undefined && !(await isIgnoredDir(dir))
      ? await listRepoFiles(dir)
      : await walk(dir);

  const boundary = gitRoot ?? dir;
  const docs = await Promise.all(
    files
      .filter((path) => isMarkdownPath(path) || isHtmlPath(path))
      .map(async (path) => {
        const absPath = resolve(dir, path);
        const isFile = await stat(absPath).then(
          (stats) => stats.isFile(),
          () => false,
        );
        // 1つずつ名指しされたファイルと違い、外を指すsymlinkを開く意図があるとは限らないので除く。
        return isFile && (await isRealPathWithinDir(boundary, absPath)) ? path : undefined;
      }),
  );
  return docs
    .filter((path) => path !== undefined)
    .map((path) => path.split(sep).join("/"))
    .sort((a, b) => a.localeCompare(b));
}

async function expandPath(path: string, cwd: string): Promise<string[]> {
  // `[id].md`のようにglobの記号を含む名前もあるため、実在するかを先に見る。
  const stats = await stat(resolve(cwd, path)).catch(() => undefined);
  if (stats?.isDirectory()) {
    const docs = await listDocsIn(resolve(cwd, path));
    return docs.map((doc) => join(path, doc));
  }
  if (stats) return [path];

  const { base, glob, isGlob } = picomatch.scan(path);
  if (!isGlob) return [];
  const baseDir = resolve(cwd, base);
  if (!(await stat(baseDir).catch(() => undefined))?.isDirectory()) return [];
  const isMatch = picomatch(glob);
  const docs = await listDocsIn(baseDir);
  return docs.filter((doc) => isMatch(doc)).map((doc) => join(base, doc));
}

/** `-f`や位置引数で渡されたファイル・ディレクトリ・globを、表示するファイルの並びへ展開する */
export async function expandPaths(paths: string[], cwd = process.cwd()): Promise<ExpandedPaths> {
  const expanded = await Promise.all(paths.map((path) => expandPath(path, cwd)));
  // `-f README.md -f .`のように重なったときは、先に指定された方を残す。
  const byAbsPath = new Map<string, string>();
  for (const path of expanded.flat()) {
    const absPath = resolve(cwd, path);
    if (!byAbsPath.has(absPath)) byAbsPath.set(absPath, path);
  }
  return {
    filePaths: [...byAbsPath.values()],
    unmatched: paths.filter((_, index) => expanded[index]?.length === 0),
  };
}

/**
 * cwdのあるリポジトリ全体のMarkdownとHTMLを、cwdからの相対パスで返す。
 * 先頭のファイルが最初に開くので、ルートのREADMEがあれば先頭に置く。
 * リポジトリの外ならundefined。
 */
export async function listRepoDocs(cwd = process.cwd()): Promise<string[] | undefined> {
  const gitRoot = findGitRoot(cwd);
  if (gitRoot === undefined) return undefined;
  const docs = await listDocsIn(gitRoot);
  const readme = docs.find((path) => /^readme\.(?:md|markdown)$/i.test(path));
  const ordered = readme === undefined ? docs : [readme, ...docs.filter((path) => path !== readme)];
  return ordered.map((path) => relative(cwd, resolve(gitRoot, path)));
}
