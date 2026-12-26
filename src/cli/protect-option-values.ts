const VALUE_OPTIONS = new Set(["-f", "--file", "--git"]);

/**
 * サブコマンドと同じ名前のオプションの値を、`--file=docs`の形に書き換える。
 *
 * gunshiは最初に現れたオプション以外の引数をサブコマンド名として探すため、そのまま渡すと
 * `mdecho -f docs`(docsディレクトリを開く)が`mdecho docs`として実行されてしまう。
 */
export function protectOptionValues(argv: string[], subCommandNames: string[]): string[] {
  const result: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] as string;
    // `--`より後ろはすべて位置引数なので触らない。
    if (arg === "--") return [...result, ...argv.slice(i)];
    const value = argv[i + 1];
    if (VALUE_OPTIONS.has(arg) && value !== undefined) {
      const name = arg === "-f" ? "--file" : arg;
      result.push(...(subCommandNames.includes(value) ? [`${name}=${value}`] : [arg, value]));
      i += 1;
    } else {
      result.push(arg);
    }
  }
  return result;
}
