import { describe, expect, test } from "bun:test";
import { findAnchorIndex, pickLineTargets, stackTops } from "./html-targets.ts";

describe("pickLineTargets", () => {
  test("同じ行で始まる要素は文書順で最初のものだけ残し、行順に並べる", () => {
    const result = pickLineTargets([
      { line: 3, item: "div" },
      { line: 3, item: "p" },
      { line: 1, item: "h1" },
      { line: 5, item: "li" },
    ]);
    expect(result.map((entry) => entry.item)).toEqual(["h1", "div", "li"]);
  });

  test("行番号が読めないものは捨てる", () => {
    expect(pickLineTargets([{ line: Number.NaN, item: "x" }])).toEqual([]);
  });
});

describe("findAnchorIndex", () => {
  test("その行以前で最も近いtarget", () => {
    expect(findAnchorIndex([2, 5, 9], 5)).toBe(1);
    expect(findAnchorIndex([2, 5, 9], 7)).toBe(1);
    expect(findAnchorIndex([2, 5, 9], 100)).toBe(2);
  });

  test("最初のtargetより前なら先頭、空なら-1", () => {
    expect(findAnchorIndex([2, 5], 1)).toBe(0);
    expect(findAnchorIndex([], 1)).toBe(-1);
  });
});

describe("stackTops", () => {
  test("重ならなければ対象の上端に揃える", () => {
    expect(
      stackTops(
        [
          { anchorTop: 0, height: 50 },
          { anchorTop: 100, height: 50 },
        ],
        8,
      ),
    ).toEqual([0, 100]);
  });

  test("前のコメントと重なるなら下へずらす", () => {
    expect(
      stackTops(
        [
          { anchorTop: 0, height: 50 },
          { anchorTop: 20, height: 50 },
          { anchorTop: 60, height: 10 },
        ],
        8,
      ),
    ).toEqual([0, 58, 116]);
  });
});
