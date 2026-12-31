import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const entry = join(import.meta.dirname, "index.ts");

describe("引数の指定を間違えたとき", () => {
  test.each([
    [["README.md", "--git"], "'--git' should be 'string'"],
    [["--file"], "'--file' or '-f' should be 'string'"],
    [["--sort", "nope"], "'--sort' should be chosen from"],
    [["docs", "show"], "'name' is required"],
  ])("%p はメッセージだけを出して終了コード1で終わる", async (args, message) => {
    const proc = Bun.spawn([process.execPath, entry, ...args, "--no-open"], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);

    expect(stdout).toContain(message);
    expect(stdout.trim().split("\n")).toHaveLength(1);
    expect(stderr).toBe("");
    expect(exitCode).toBe(1);
  });
});
