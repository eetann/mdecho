import { describe, expect, test } from "bun:test";
import { toggleTaskMarker } from "./toggle-task.ts";

describe("toggleTaskMarker", () => {
  test("指定した行の[ ]と[x]だけを書き換える", () => {
    const source = "# 題\n\n- [ ] 1つ目\n- [x] 2つ目 [ ]\n";
    expect(toggleTaskMarker(source, 3, true)).toBe("# 題\n\n- [x] 1つ目\n- [x] 2つ目 [ ]\n");
    expect(toggleTaskMarker(source, 4, false)).toBe("# 題\n\n- [ ] 1つ目\n- [ ] 2つ目 [ ]\n");
  });

  test("入れ子、番号付き、引用の中の項目も書き換える", () => {
    expect(toggleTaskMarker("- [ ] 親\n  - [ ] 子\n", 2, true)).toBe("- [ ] 親\n  - [x] 子\n");
    expect(toggleTaskMarker("1. [ ] a\n2) [ ] b\n", 1, true)).toBe("1. [x] a\n2) [ ] b\n");
    expect(toggleTaskMarker("> * [X] a\n", 1, false)).toBe("> * [ ] a\n");
    expect(toggleTaskMarker("- - [ ] a\n", 1, true)).toBe("- - [x] a\n");
  });

  test("CRLF、BOM、タブはそのまま残す", () => {
    expect(toggleTaskMarker("\uFEFF- [ ] a\r\n-\t[ ] b\r\n", 2, true)).toBe(
      "\uFEFF- [ ] a\r\n-\t[x] b\r\n",
    );
    expect(toggleTaskMarker("\uFEFF- [ ] a\n", 1, true)).toBe("\uFEFF- [x] a\n");
  });

  test("コードブロックやフロントマターの中、項目でない行は対象にしない", () => {
    expect(toggleTaskMarker("```md\n- [ ] a\n```\n", 2, true)).toBeUndefined();
    expect(toggleTaskMarker("    - [ ] a\n", 1, true)).toBeUndefined();
    expect(toggleTaskMarker("---\nx:\n- [ ] a\n---\n", 3, true)).toBeUndefined();
    expect(toggleTaskMarker("- a\n本文 [ ]\n", 1, true)).toBeUndefined();
    expect(toggleTaskMarker("- [ ] a\n", 9, true)).toBeUndefined();
  });
});
