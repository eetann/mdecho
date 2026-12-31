// コメントや既読と同じく、このタブの中だけで覚えておく。ファイルごとに分けて持つ。
const STORAGE_KEY_PREFIX = "mdecho:folded:";

/** 畳んでいる節のキーを読む */
export function loadFolded(relPath: string): Set<string> {
  try {
    const value: unknown = JSON.parse(
      sessionStorage.getItem(`${STORAGE_KEY_PREFIX}${relPath}`) ?? "[]",
    );
    return new Set(Array.isArray(value) ? value.filter((key) => typeof key === "string") : []);
  } catch {
    // sessionStorageが使えない、または壊れたデータは無視
    return new Set();
  }
}

export function saveFolded(relPath: string, folded: ReadonlySet<string>): void {
  try {
    if (folded.size === 0) {
      sessionStorage.removeItem(`${STORAGE_KEY_PREFIX}${relPath}`);
      return;
    }
    sessionStorage.setItem(`${STORAGE_KEY_PREFIX}${relPath}`, JSON.stringify([...folded]));
  } catch {
    // sessionStorageが使えない環境(プライベートブラウジング等)は無視
  }
}
