# 読みやすさの検査用の文書

最初の段落です。句点ごとに表示上の改行が入ります。「開き括弧で始まる文」も左端が揃います。

二つ目の段落です。前の段落との間隔を測ります。

## 折り返しと字間

設定ファイルを置く場所は実行するユーザーのホームディレクトリの下になるので、起動したあとに書き換えた場合の扱いや、保存し直したときの挙動も含めて、最初に確認しておくと後から困ることがありません。

設定ファイルはTypeScriptではなくJSONCで書き、`contentWidth`の既定値は1024です。

長いURLは https://example.com/very/long/path/that/never/ends/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa のように途中で折り返します。

## 塊の間隔

箇条書きの前置きになる段落です。

- 一つ目の項目
- 二つ目の項目
  - ネストした項目
  - ネストした次の項目
- 三つ目の項目

箇条書きのあとの段落です。

> 引用の中の文章です。[リンク](https://example.com/)も入ります。

### 小見出し

小見出しの下の段落です。

## 表

| 項目   | 説明                |
| :----- | :------------------ |
| 一行目 | `code` の入ったセル |
| 二行目 | `code` の入ったセル |
| 三行目 | `code` の入ったセル |
| 四行目 | `code` の入ったセル |

## コード

```ts
// 日本語のcommentとcodeが混ざった行
export function greet(name: string): string {

  return `こんにちは、${name}さん。`;
}
```

最後の段落です。

#### 四段目の見出し

本文です。

##### 五段目の見出し

本文です。

###### 六段目の見出し

本文です。
