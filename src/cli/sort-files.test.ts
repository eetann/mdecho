import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sortFiles } from "./sort-files.ts";

let dir: string;

async function write(path: string, mtimeSeconds: number) {
  await writeFile(join(dir, path), "# test\n");
  await utimes(join(dir, path), mtimeSeconds, mtimeSeconds);
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mdecho-sort-"));
  await write("a.md", 2000);
  await write("b.md", 3000);
  await write("c.md", 1000);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("sortFiles", () => {
  test("argsは渡された順のまま", async () => {
    expect(await sortFiles(["c.md", "a.md", "b.md"], "args", dir)).toEqual([
      "c.md",
      "a.md",
      "b.md",
    ]);
  });

  test("pathは先頭の./を無視してパス順にする", async () => {
    expect(await sortFiles(["c.md", "./b.md", "a.md"], "path", dir)).toEqual([
      "a.md",
      "./b.md",
      "c.md",
    ]);
  });

  test("mtimeは新しいものを先にする", async () => {
    expect(await sortFiles(["c.md", "a.md", "b.md"], "mtime", dir)).toEqual([
      "b.md",
      "a.md",
      "c.md",
    ]);
  });

  test("mtimeは調べられないファイルを末尾に置く", async () => {
    expect(await sortFiles(["none.md", "c.md"], "mtime", dir)).toEqual(["c.md", "none.md"]);
  });
});
