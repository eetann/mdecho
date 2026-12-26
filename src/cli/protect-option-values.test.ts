import { describe, expect, test } from "bun:test";
import { protectOptionValues } from "./protect-option-values.ts";

const protect = (...argv: string[]) => protectOptionValues(argv, ["docs", "font-ls"]);

describe("protectOptionValues", () => {
  test("サブコマンドと同じ名前の値を、オプションにつなげる", () => {
    expect(protect("-f", "docs", "--read")).toEqual(["--file=docs", "--read"]);
    expect(protect("--file", "docs", "--git", "docs")).toEqual(["--file=docs", "--git=docs"]);
  });

  test("それ以外の値とサブコマンドの呼び出しは変えない", () => {
    expect(protect("-f", "a.md", "--no-open")).toEqual(["-f", "a.md", "--no-open"]);
    expect(protect("docs", "show", "cli-reference")).toEqual(["docs", "show", "cli-reference"]);
    expect(protect("-f")).toEqual(["-f"]);
  });

  test("--より後ろは変えない", () => {
    expect(protect("--", "-f", "docs")).toEqual(["--", "-f", "docs"]);
  });
});
