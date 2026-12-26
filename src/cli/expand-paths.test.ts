import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { expandPaths, listRepoDocs } from "./expand-paths.ts";

let dir: string;

async function write(path: string) {
  await mkdir(join(dir, path, ".."), { recursive: true });
  await writeFile(join(dir, path), "# test\n");
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mdecho-expand-"));
  for (const path of [
    "README.md",
    "AGENTS.md",
    "docs/a.md",
    "docs/b.html",
    "docs/c.txt",
    "docs/deep/d.markdown",
    "ignored/x.md",
    "node_modules/pkg/README.md",
  ]) {
    await write(path);
  }
  await writeFile(join(dir, ".gitignore"), "ignored/\nnode_modules/\n");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function initRepo() {
  await $`git init -q -b main && git config user.email t@example.com && git config user.name t && git add -A && git commit -q -m init`.cwd(
    dir,
  );
}

describe("expandPaths", () => {
  test("ファイルは拡張子に関わらず、渡された表記と順番のまま返す", async () => {
    expect(await expandPaths(["./docs/c.txt", "README.md"], dir)).toEqual({
      filePaths: ["./docs/c.txt", "README.md"],
      unmatched: [],
    });
  });

  test("ディレクトリは配下のMarkdownとHTMLに展開する", async () => {
    await initRepo();
    const { filePaths } = await expandPaths(["docs"], dir);
    expect(filePaths).toEqual(["docs/a.md", "docs/b.html", "docs/deep/d.markdown"]);
  });

  test("絶対パスのディレクトリは絶対パスのまま展開する", async () => {
    const { filePaths } = await expandPaths([join(dir, "docs/deep")], dir);
    expect(filePaths).toEqual([join(dir, "docs/deep/d.markdown")]);
  });

  test("globはMarkdownとHTMLだけに当て、*は階層をまたがない", async () => {
    await initRepo();
    expect((await expandPaths(["docs/*"], dir)).filePaths).toEqual(["docs/a.md", "docs/b.html"]);
    expect((await expandPaths(["**/*.{md,markdown}"], dir)).filePaths).toEqual([
      "AGENTS.md",
      "docs/a.md",
      "docs/deep/d.markdown",
      "README.md",
    ]);
    expect((await expandPaths(["../*.md"], join(dir, "docs"))).filePaths).toEqual([
      "../AGENTS.md",
      "../README.md",
    ]);
  });

  test("リポジトリの外でもnode_modulesは除く", async () => {
    const { filePaths } = await expandPaths(["."], dir);
    expect(filePaths).toContain("ignored/x.md");
    expect(filePaths.some((path) => path.includes("node_modules"))).toBe(false);
  });

  test("gitignoreされたファイルは除くが、ignoreされたディレクトリ自身を指定すれば返す", async () => {
    await initRepo();
    expect((await expandPaths(["."], dir)).filePaths).not.toContain("ignored/x.md");
    expect((await expandPaths(["ignored"], dir)).filePaths).toEqual(["ignored/x.md"]);
    expect((await expandPaths(["ignored/*.md"], dir)).filePaths).toEqual(["ignored/x.md"]);
  });

  test("globの記号を含む名前のファイルは、そのファイルとして扱う", async () => {
    await write("docs/[a].md");
    expect((await expandPaths(["docs/[a].md"], dir)).filePaths).toEqual(["docs/[a].md"]);
  });

  test("重なった指定は1つにまとめ、先に指定された位置に残す", async () => {
    const { filePaths } = await expandPaths(["docs/deep/d.markdown", "./docs/a.md", "docs"], dir);
    expect(filePaths).toEqual(["docs/deep/d.markdown", "./docs/a.md", "docs/b.html"]);
  });

  test("何にも当たらなかった指定をunmatchedで返す", async () => {
    await mkdir(join(dir, "empty"));
    const paths = ["missing.md", "empty", "docs/*.mdx", "nowhere/*.md", "README.md"];
    expect(await expandPaths(paths, dir)).toEqual({
      filePaths: ["README.md"],
      unmatched: ["missing.md", "empty", "docs/*.mdx", "nowhere/*.md"],
    });
  });
});

describe("listRepoDocs", () => {
  test("untrackedも含め、削除・ignoreされたファイルは除いて、READMEを先頭に返す", async () => {
    await initRepo();
    await write(".notes/new.md");
    await rm(join(dir, "docs/a.md"));
    expect(await listRepoDocs(dir)).toEqual([
      "README.md",
      ".notes/new.md",
      "AGENTS.md",
      "docs/b.html",
      "docs/deep/d.markdown",
    ]);
  });

  test("サブディレクトリから実行してもリポジトリ全体を返す", async () => {
    await initRepo();
    expect(await listRepoDocs(join(dir, "docs"))).toEqual([
      "../README.md",
      "../AGENTS.md",
      "a.md",
      "b.html",
      "deep/d.markdown",
    ]);
  });

  test("リポジトリの外を指すsymlinkは除く", async () => {
    await initRepo();
    const outside = await mkdtemp(join(tmpdir(), "mdecho-outside-"));
    try {
      await writeFile(join(outside, "secret.md"), "secret");
      await symlink(join(outside, "secret.md"), join(dir, "link.md"));
      await symlink(join(dir, "README.md"), join(dir, "inside.md"));
      const docs = await listRepoDocs(dir);
      expect(docs).not.toContain("link.md");
      expect(docs).toContain("inside.md");
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  test("リポジトリの外ならundefinedを返す", async () => {
    expect(await listRepoDocs(dir)).toBeUndefined();
  });
});
