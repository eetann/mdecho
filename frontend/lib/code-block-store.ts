// 節の折りたたみと同じく、このタブの中だけで覚えておく。ファイルごとに分けて持つ。
const STORAGE_KEY_PREFIX = "mdecho:code:";

/** wrapは折り返し、expandedは高さ制限を解いて全体を開いた状態 */
export type CodeBlockFlag = "wrap" | "expanded";

/** フラグが立っているコードブロックを、本文の中の順番(0始まり)で返す */
export function loadCodeFlags(relPath: string, flag: CodeBlockFlag): Set<number> {
  try {
    const value: unknown = JSON.parse(
      sessionStorage.getItem(`${STORAGE_KEY_PREFIX}${flag}:${relPath}`) ?? "[]",
    );
    return new Set(Array.isArray(value) ? value.filter((index) => typeof index === "number") : []);
  } catch {
    // sessionStorageが使えない、または壊れたデータは無視
    return new Set();
  }
}

export function saveCodeFlag(
  relPath: string,
  flag: CodeBlockFlag,
  index: number,
  on: boolean,
): void {
  const indexes = loadCodeFlags(relPath, flag);
  if (on) indexes.add(index);
  else indexes.delete(index);
  try {
    sessionStorage.setItem(`${STORAGE_KEY_PREFIX}${flag}:${relPath}`, JSON.stringify([...indexes]));
  } catch {
    // sessionStorageが使えない環境(プライベートブラウジング等)は無視
  }
}
