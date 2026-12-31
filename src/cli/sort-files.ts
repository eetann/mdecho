import { stat } from "node:fs/promises";
import { normalize, resolve } from "node:path";

export const SORT_ORDERS = ["args", "path", "mtime"] as const;

export type SortOrder = (typeof SORT_ORDERS)[number];

/** 更新日時が新しい順。調べられないファイルは末尾に置き、同じ日時は元の順を保つ */
async function sortByMtime(filePaths: readonly string[], cwd: string): Promise<string[]> {
  const files = await Promise.all(
    filePaths.map(async (filePath) => ({
      filePath,
      mtime: await stat(resolve(cwd, filePath)).then(
        (stats) => stats.mtimeMs,
        () => 0,
      ),
    })),
  );
  return files.sort((a, b) => b.mtime - a.mtime).map((file) => file.filePath);
}

/** ファイル一覧に出す順へ並べ替える。`args`は渡された順のまま */
export async function sortFiles(
  filePaths: readonly string[],
  order: SortOrder,
  cwd = process.cwd(),
): Promise<string[]> {
  switch (order) {
    case "args":
      return [...filePaths];
    case "path":
      // "./a.md"と"a.md"が離れないよう、表記をそろえて比べる。
      return [...filePaths].sort((a, b) => normalize(a).localeCompare(normalize(b)));
    case "mtime":
      return sortByMtime(filePaths, cwd);
  }
}
