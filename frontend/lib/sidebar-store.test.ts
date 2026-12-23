import { describe, expect, test } from "bun:test";
import { clampSidebarWidth, MIN_SIDEBAR_WIDTH } from "./sidebar-store.ts";

describe("clampSidebarWidth", () => {
  test("範囲内ならそのまま(整数に丸める)", () => {
    expect(clampSidebarWidth(250.4, 1600, true)).toBe(250);
  });

  test("最小幅より狭くはならない", () => {
    expect(clampSidebarWidth(10, 1600, true)).toBe(MIN_SIDEBAR_WIDTH);
  });

  test("本文の横に並べるときは、画面幅の4割を超えない", () => {
    expect(clampSidebarWidth(600, 1300, true)).toBe(520);
  });

  test("本文に重ねるときは、画面幅の7割5分まで広げられる", () => {
    expect(clampSidebarWidth(600, 600, false)).toBe(450);
  });

  test("広い画面でも640pxを超えない", () => {
    expect(clampSidebarWidth(2000, 4000, true)).toBe(640);
  });

  test("画面が極端に狭くても最小幅は保つ", () => {
    expect(clampSidebarWidth(300, 200, true)).toBe(MIN_SIDEBAR_WIDTH);
  });
});
