// 画面からファイルに書き込むと、その変更でライブリロードが走る。応答を受けて後始末を
// する前にリロードされないよう、書き込み中であることをここで共有する。
let pending: Promise<unknown> = Promise.resolve();

export function trackWrite(write: Promise<unknown>): void {
  pending = Promise.allSettled([pending, write]);
}

export function afterPendingWrites(): Promise<unknown> {
  return pending;
}
