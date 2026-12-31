import { describe, expect, test } from "bun:test";
import { loadFolded, saveFolded } from "./fold-store.ts";
import { provideSessionStorage } from "./session-storage.test-utils.ts";

provideSessionStorage();

describe("fold-store", () => {
  test("畳んだ節をファイルごとに読み戻す", () => {
    saveFolded("a.md", new Set(["概要"]));
    expect(loadFolded("a.md")).toEqual(new Set(["概要"]));
    expect(loadFolded("b.md")).toEqual(new Set());
  });

  test("全部開いたら保存を消す", () => {
    saveFolded("a.md", new Set(["概要"]));
    saveFolded("a.md", new Set());
    expect(sessionStorage.length).toBe(0);
  });

  test("壊れたデータは空として扱う", () => {
    sessionStorage.setItem("mdecho:folded:a.md", "not json");
    expect(loadFolded("a.md")).toEqual(new Set());
    sessionStorage.setItem("mdecho:folded:a.md", JSON.stringify(["概要", 1]));
    expect(loadFolded("a.md")).toEqual(new Set(["概要"]));
  });
});
