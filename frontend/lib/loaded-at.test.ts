import { expect, test } from "bun:test";
import { formatLoadedAt } from "./loaded-at.ts";

test("桁を揃えて日付と時刻を出す", () => {
  expect(formatLoadedAt(new Date(2026, 0, 2, 3, 4, 5))).toBe("2026/01/02 03:04:05");
});
