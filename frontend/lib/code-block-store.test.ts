import { describe, expect, test } from "bun:test";
import { loadCodeFlags, saveCodeFlag } from "./code-block-store.ts";
import { provideSessionStorage } from "./session-storage.test-utils.ts";

provideSessionStorage();

describe("コードブロックの状態", () => {
  test("ファイルとフラグごとに分けて覚え、外せる", () => {
    saveCodeFlag("a.md", "wrap", 1, true);
    saveCodeFlag("a.md", "expanded", 2, true);

    expect([...loadCodeFlags("a.md", "wrap")]).toEqual([1]);
    expect([...loadCodeFlags("a.md", "expanded")]).toEqual([2]);
    expect(loadCodeFlags("b.md", "wrap").size).toBe(0);

    saveCodeFlag("a.md", "wrap", 1, false);
    expect(loadCodeFlags("a.md", "wrap").size).toBe(0);
  });

  test("壊れたデータは無視する", () => {
    sessionStorage.setItem("mdecho:code:wrap:a.md", "{");
    expect(loadCodeFlags("a.md", "wrap").size).toBe(0);
  });
});
