import { describe, expect, test } from "bun:test";
import {
  columnOffset,
  findAnchorIndex,
  pickLineTargets,
  splitTextLines,
  stackTops,
} from "./html-targets.ts";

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

describe("columnOffset", () => {
  const base = { maxScroll: 1000, columnHeight: 500 };

  test("コメントがHTMLの下端に収まっていれば、iframeのスクロール量と同じ", () => {
    expect(columnOffset({ ...base, scrollY: 300, contentBottom: 1400 })).toBe(300);
    expect(columnOffset({ ...base, scrollY: 1000, contentBottom: 1500 })).toBe(1000);
  });

  test("はみ出した分は、スクロールの最後の区間で余分にずらす", () => {
    // はみ出しは1700 - 1500 = 200
    expect(columnOffset({ ...base, scrollY: 700, contentBottom: 1700 })).toBe(700);
    expect(columnOffset({ ...base, scrollY: 900, contentBottom: 1700 })).toBe(1000);
    // 一番下までスクロールすると、列の最後(1700)がちょうど見える
    expect(columnOffset({ ...base, scrollY: 1000, contentBottom: 1700 })).toBe(1200);
  });

  test("スクロールできないHTMLでも、はみ出した分だけずらす", () => {
    expect(columnOffset({ scrollY: 0, maxScroll: 0, columnHeight: 500, contentBottom: 650 })).toBe(
      150,
    );
  });
});

describe("splitTextLines", () => {
  test("改行で分け、空白だけの行は飛ばす。範囲は前後の空白を含まない", () => {
    expect(splitTextLines(["  a b \n\n c"])).toEqual([
      { index: 0, start: { segment: 0, offset: 2 }, end: { segment: 0, offset: 5 } },
      { index: 2, start: { segment: 0, offset: 9 }, end: { segment: 0, offset: 10 } },
    ]);
  });

  test("テキストノードをまたぐ行", () => {
    expect(splitTextLines(["const", " x\ny", ""])).toEqual([
      { index: 0, start: { segment: 0, offset: 0 }, end: { segment: 1, offset: 2 } },
      { index: 1, start: { segment: 1, offset: 3 }, end: { segment: 1, offset: 4 } },
    ]);
  });

  test("先頭の改行も1行と数える", () => {
    expect(splitTextLines(["\na\n"]).map((line) => line.index)).toEqual([1]);
  });
});
