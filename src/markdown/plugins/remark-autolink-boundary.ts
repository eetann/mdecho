import type { Root } from "mdast";
import type {} from "remark-parse";
import type { Data, Plugin } from "unified";

// micromark-util-typesは直接の依存ではないので、remark-parseが公開している型からたどる
type Extension = NonNullable<Data["micromarkExtensions"]>[number];
type Construct = Exclude<NonNullable<NonNullable<Extension["text"]>[string]>, readonly unknown[]>;
type Tokenizer = Construct["tokenize"];
type State = Parameters<Tokenizer>[1];
type Code = Parameters<State>[0];

/**
 * 記法なしで書いたURL(`https://...`や`www....`)をここで終わらせる、全角の約物。
 * 「・」や「ー」はWikipediaなどの日本語URLにそのまま現れるので入れない。
 */
const BOUNDARY_CHARACTERS = new Set(
  Array.from("、。，．：；！？（）［］｛｝「」『』【】〈〉《》〔〕“”‘’", (character) =>
    character.charCodeAt(0),
  ),
);

const TARGET_CONSTRUCT_NAMES = new Set(["protocolAutolink", "wwwAutolink"]);

function isBoundary(code: Code): boolean {
  return code !== null && BOUNDARY_CHARACTERS.has(code);
}

/**
 * 元のtokenizerに、全角の約物を「入力の終わり」(null)として見せる。
 * 末尾の`.`や`)`をリンクから外す判定も、元の実装のまま約物の手前で働く。
 */
function stopAtBoundary(construct: Construct): Construct {
  const tokenize: Tokenizer = function (effects, ok, nok) {
    let finished = false;
    let actualCode: Code = null;

    // 抜けた後の状態まで包むと、URL以外の文章でも約物がnullに化けてしまう
    const finishWith =
      (next: State): State =>
      () => {
        finished = true;
        return next(actualCode);
      };
    const wrap =
      (state: State): State =>
      (code) => {
        actualCode = code;
        const next = state(isBoundary(code) ? null : code);
        return finished || next === undefined ? next : wrap(next);
      };

    // `www.`は直前の文字が限られているので、全角の約物の直後は文頭と同じ扱いにする
    const context: typeof this = Object.create(this, {
      previous: { value: isBoundary(this.previous) ? null : this.previous },
    });
    return wrap(construct.tokenize.call(context, effects, finishWith(ok), finishWith(nok)));
  };

  const { previous } = construct;
  return {
    ...construct,
    tokenize,
    previous:
      previous &&
      function (code) {
        return isBoundary(code) || previous.call(this, code);
      },
  };
}

function patchExtension(extension: Extension): Extension {
  if (!extension.text) {
    return extension;
  }
  const patch = (construct: Construct) =>
    TARGET_CONSTRUCT_NAMES.has(construct.name ?? "") ? stopAtBoundary(construct) : construct;
  const text = Object.fromEntries(
    Object.entries(extension.text).map(([code, constructs]) => [
      code,
      Array.isArray(constructs) ? constructs.map(patch) : constructs && patch(constructs),
    ]),
  );
  return { ...extension, text };
}

/**
 * GFMの自動リンクは空白か`<`まで続くため、「（https://example.com）と、」のように
 * 空白を挟まない日本語では後ろの文章や強調まで飲み込んでしまう。それを全角の約物で止める。
 * remarkGfmが登録した拡張を差し替えるので、必ずremarkGfmより後に置くこと。
 */
export const remarkAutolinkBoundary: Plugin<[], Root> = function remarkAutolinkBoundary() {
  const data = this.data();
  data.micromarkExtensions = data.micromarkExtensions?.map(patchExtension);
};
