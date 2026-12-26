import { git } from "./exec.ts";

function splitNul(stdout: string): string[] {
  return stdout.split("\0").filter((path) => path !== "");
}

/**
 * dirの配下にある、gitが管理しているファイルをdirからの相対パスで返す。
 * AIがたった今書いたファイルも読めるよう、gitignoreされていないuntrackedのファイルも含める。
 * 作業ツリーから消されたファイルも混ざりうるので、実在するかは呼び出し側で確かめること。
 */
export async function listRepoFiles(dir: string): Promise<string[]> {
  const stdout = await git(["ls-files", "--cached", "--others", "--exclude-standard", "-z"], dir);
  // コンフリクト中のファイルはstageの数だけ並ぶので、1つにまとめる。
  return [...new Set(splitNul(stdout))];
}

/** dir自身がgitignoreされているか */
export async function isIgnoredDir(dir: string): Promise<boolean> {
  // 該当しないときはexit 1になり、gitが例外を投げる。
  return git(["check-ignore", "-q", "--", dir], dir).then(
    () => true,
    () => false,
  );
}
