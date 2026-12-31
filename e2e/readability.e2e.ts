/**
 * 日本語を読みやすくするための施策が、デザインを変えても効いていることの検査。
 *
 * 色や余白の値そのものは固定しない。「段落と箇条書きの間は、段落どうしの間より狭い」のような
 * 関係と、「宣言を外すと見え方が変わる = 今は効いている」ことだけを確かめる。
 * 実行には`bun run build`と`bunx playwright install chromium`が要る。
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright";
import { FIXTURE, type Harness, openMarkdown } from "./harness.ts";

let harness: Harness;
let page: Page;

beforeAll(async () => {
  harness = await openMarkdown([FIXTURE]);
  page = harness.page;
}, 60_000);

afterAll(async () => {
  await harness?.close();
});

/** 本文の中で、指定した文字列を含むいちばん内側の要素のCSSの値 */
function styleOf(selector: string, property: string): Promise<string> {
  return page.evaluate(
    ([sel, prop]) => {
      const element = document.querySelector(sel);
      if (!element) throw new Error(`要素がありません: ${sel}`);
      return getComputedStyle(element).getPropertyValue(prop);
    },
    [selector, property] as const,
  );
}

describe("折り返しと字間", () => {
  test("文節で折り返す", async () => {
    const [phrase, normal] = await page.evaluate(() => {
      const p = [...document.querySelectorAll<HTMLElement>(".markdown-body p")].find((element) =>
        element.textContent?.startsWith("設定ファイルを置く場所"),
      )!;
      const text = document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode() as Text;
      const lineStarts = () => {
        const starts: number[] = [];
        let previousTop = Number.NEGATIVE_INFINITY;
        for (let i = 0; i < text.length; i += 1) {
          const range = document.createRange();
          range.setStart(text, i);
          range.setEnd(text, i + 1);
          const { top } = range.getBoundingClientRect();
          if (top > previousTop + 4) starts.push(i);
          previousTop = top;
        }
        return starts;
      };
      // 折り返しが何度も起きる幅に固定して比べる
      p.style.width = "20em";
      const before = lineStarts();
      p.style.wordBreak = "normal";
      const after = lineStarts();
      p.removeAttribute("style");
      return [before, after];
    });
    expect(phrase!.length).toBeGreaterThan(2);
    expect(phrase).not.toEqual(normal!);
  });

  test("禁則は厳しめにする", async () => {
    expect(await styleOf(".markdown-body p", "line-break")).toBe("strict");
  });

  test("行末を余らせるtext-wrapは使わない(TASK-0008で読みにくいと判断した)", async () => {
    for (const selector of [".markdown-body p", ".markdown-body h1", ".markdown-body h2"]) {
      expect(await styleOf(selector, "text-wrap-style")).toBe("auto");
    }
  });

  test("和欧間にアキが入り、コードブロックには入らない", async () => {
    const width = await page.evaluate(() => {
      const measure = (element: HTMLElement, value: string) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        // 折り返すと幅が行の長さで頭打ちになるので、1行に伸ばして比べる
        element.style.whiteSpace = "nowrap";
        const original = range.getBoundingClientRect().width;
        element.style.setProperty("text-autospace", value);
        const changed = range.getBoundingClientRect().width;
        element.style.removeProperty("text-autospace");
        element.style.removeProperty("white-space");
        return { original, changed };
      };
      const p = [...document.querySelectorAll<HTMLElement>(".markdown-body p")].find((element) =>
        element.textContent?.startsWith("設定ファイルはTypeScript"),
      )!;
      const line = document.querySelector<HTMLElement>(".markdown-body pre .line span")!;
      return { body: measure(p, "no-autospace"), code: measure(line, "normal") };
    });
    expect(width.body.original).toBeGreaterThan(width.body.changed);
    expect(await styleOf(".markdown-body pre code", "text-autospace")).toBe("no-autospace");
  });

  test("行頭の開き括弧を1行目から詰める", async () => {
    expect(await styleOf(".markdown-body p", "text-spacing-trim")).toBe("trim-start");
  });

  test("句点ごとに改行し、左端が揃う", async () => {
    const rects = await page.evaluate(() =>
      [...document.querySelectorAll(".markdown-body > p:first-of-type .mdecho-sentence")].map(
        (sentence) => {
          const { top, bottom, left } = sentence.getBoundingClientRect();
          return { top, bottom, left };
        },
      ),
    );
    expect(rects.length).toBe(3);
    for (const [index, rect] of rects.entries()) {
      const previous = rects[index - 1];
      if (!previous) continue;
      expect(rect.top).toBeGreaterThanOrEqual(previous.bottom - 0.5);
      expect(rect.left).toBeCloseTo(previous.left, 1);
    }
  });

  test("長いURLや表で本文が横にはみ出さない", async () => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

describe("文字と行間", () => {
  test("本文のフォントは日本語のゴシック体を優先順に持つ", async () => {
    const family = await styleOf(".markdown-body p", "font-family");
    const order = ["Hiragino Sans", "BIZ UDPGothic", "Yu Gothic Medium", "Noto Sans JP"].map(
      (name) => family.indexOf(name),
    );
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  test("行間はCJK本文の目安(1.7〜2.0)に収まり、h2より緩くならない", async () => {
    const size = Number.parseFloat(await styleOf(".markdown-body p", "font-size"));
    const pitch = Number.parseFloat(await styleOf(".markdown-body p", "line-height"));
    const h2Pitch = Number.parseFloat(await styleOf(".markdown-body h2", "line-height"));
    expect(size).toBeGreaterThanOrEqual(16);
    expect(pitch / size).toBeGreaterThanOrEqual(1.7);
    expect(pitch / size).toBeLessThanOrEqual(2);
    expect(h2Pitch).toBeGreaterThanOrEqual(pitch);
  });

  test("h4〜h6は本文より小さくせず、互いと本文を見分けられる", async () => {
    const looks = await page.evaluate(() =>
      ["p", "h4", "h5", "h6"].map((tag) => {
        const element = document.querySelector(`.markdown-body ${tag}`)!;
        const style = getComputedStyle(element);
        return {
          size: Number.parseFloat(style.fontSize),
          // サイズ以外の手がかりだけを並べる
          cue: [
            style.fontWeight,
            style.color,
            style.letterSpacing,
            getComputedStyle(element, "::before").width,
          ].join(" "),
        };
      }),
    );
    for (const { size } of looks.slice(1)) expect(size).toBeGreaterThanOrEqual(looks[0]!.size);
    expect(new Set(looks.map(({ cue }) => cue)).size).toBe(looks.length);
  });

  test("文字サイズと行間の設定が、本文と行番号に効く", async () => {
    const result = await page.evaluate(() => {
      const root = document.documentElement;
      root.style.setProperty("--mdecho-font-size", "20px");
      root.style.setProperty("--mdecho-line-height", "2");
      const read = (selector: string) => getComputedStyle(document.querySelector(selector)!);
      const values = {
        size: read(".markdown-body p").fontSize,
        pitch: read(".markdown-body p").lineHeight,
        gutter: read(".mdecho-line-number-gutter").fontSize,
      };
      root.removeAttribute("style");
      return values;
    });
    expect(result).toEqual({ size: "20px", pitch: "40px", gutter: "20px" });
  });

  test("コードブロックの空行にも1行ぶんの高さがある", async () => {
    const heights = await page.evaluate(() =>
      [...document.querySelectorAll(".markdown-body pre .line")].map(
        (line) => line.getBoundingClientRect().height,
      ),
    );
    expect(Math.min(...heights)).toBeGreaterThan(0);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1);
  });

  test("行番号が、本文の1行目の文字と縦に揃う", async () => {
    // 行番号は本文の寸法が変わった次の描画で追従するため、直前の検査の影響が消えて揃うのを待つ
    const aligned = await page.waitForFunction(
      () => {
        const center = (element: Element) => {
          const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
          const range = document.createRange();
          range.selectNodeContents(text);
          const rect = range.getClientRects()[0]!;
          return rect.top + rect.height / 2;
        };
        const numbers = [...document.querySelectorAll(".mdecho-line-number")];
        const gaps = ["h1", "h2", "h3", "blockquote p"].map((selector) => {
          const target = document.querySelector(`.markdown-body ${selector}`)!;
          const lineElement = target.closest("[data-line]") ?? target.querySelector("[data-line]")!;
          const line = lineElement.getAttribute("data-line");
          const number = numbers.find((element) => element.textContent === line)!;
          return Math.abs(center(number) - center(target));
        });
        return gaps.every((gap) => gap < 2) ? gaps : null;
      },
      undefined,
      { timeout: 3_000 },
    );
    const gaps = (await aligned.jsonValue())!;
    expect(gaps).toHaveLength(4);
    for (const gap of gaps) expect(gap).toBeLessThan(2);
  });
});

describe("塊の間隔", () => {
  test("段落→箇条書き < 項目どうし < 段落どうし < 箇条書き→段落 < 見出しの上", async () => {
    const gaps = await page.evaluate(() => {
      const gap = (upper: Element, lower: Element) =>
        lower.getBoundingClientRect().top - upper.getBoundingClientRect().bottom;
      const find = (selector: string, text: string) =>
        [...document.querySelectorAll(`.markdown-body ${selector}`)].find((element) =>
          element.textContent?.trim().startsWith(text),
        )!;
      const intro = find("p", "箇条書きの前置き");
      const list = intro.nextElementSibling!;
      const [first, second, third] = [...list.children];
      const nested = second!.querySelector("ul")!;
      const heading = find("h2", "塊の間隔");
      return {
        intro: gap(intro, list),
        items: gap(first!, second!),
        nestedItems: gap(nested.children[0]!, nested.children[1]!),
        afterNested: gap(second!, third!),
        paragraphs: gap(find("p", "最初の段落"), find("p", "二つ目の段落")),
        afterList: gap(list, list.nextElementSibling!),
        beforeHeading: gap(heading.previousElementSibling!, heading),
        afterHeading: gap(heading, intro),
      };
    });
    expect(gaps.intro).toBeGreaterThan(0);
    expect(gaps.items).toBeGreaterThan(gaps.intro);
    expect(gaps.paragraphs).toBeGreaterThan(gaps.items);
    expect(gaps.afterList).toBeGreaterThan(gaps.paragraphs);
    expect(gaps.beforeHeading).toBeGreaterThan(gaps.afterList);
    // 見出しは下の本文に付く
    expect(gaps.beforeHeading).toBeGreaterThan(gaps.afterHeading);
    // 階層を戻るところだけ余分に空かない
    expect(gaps.nestedItems).toBeCloseTo(gaps.items, 1);
    expect(gaps.afterNested).toBeCloseTo(gaps.items, 1);
  });

  test("ネストしたリストにガイド線がある", async () => {
    const width = await styleOf(".markdown-body li > ul", "border-left-width");
    expect(Number.parseFloat(width)).toBeGreaterThan(0);
  });

  test("カーソル行の印で文字の位置が動かない", async () => {
    const [before, after] = await page.evaluate(() => {
      const target = [...document.querySelectorAll(".markdown-body p[data-line]")].find(
        (element) => !element.hasAttribute("data-mdecho-cursor"),
      )!;
      const left = () => {
        const range = document.createRange();
        range.selectNodeContents(target);
        return range.getClientRects()[0]!.left;
      };
      const original = left();
      target.setAttribute("data-mdecho-cursor", "");
      const marked = left();
      target.removeAttribute("data-mdecho-cursor");
      return [original, marked];
    });
    expect(after).toBeCloseTo(before!, 1);
  });
});

/** 半透明の色も含め、下から順に重ねた結果のRGB。CSSのどの色表記でも扱えるようcanvasに塗って読む */
async function readColors(theme: "light" | "dark") {
  return page.evaluate((name) => {
    const root = document.documentElement;
    const original = root.getAttribute("data-theme")!;
    root.setAttribute("data-theme", name);
    const context = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true })!;
    const paint = (layers: string[]) => {
      context.clearRect(0, 0, 1, 1);
      for (const layer of layers) {
        context.fillStyle = layer;
        context.fillRect(0, 0, 1, 1);
      }
      return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
    };
    /** 要素の下に敷かれている背景を、祖先から順に集める */
    const layersOf = (element: Element) => {
      const layers: string[] = [];
      for (let node: Element | null = element; node; node = node.parentElement) {
        layers.unshift(getComputedStyle(node).backgroundColor);
      }
      return ["#ffffff", ...layers];
    };
    const background = (element: Element) => paint(layersOf(element));
    const pair = (element: Element) => ({
      text: paint([...layersOf(element), getComputedStyle(element).color]),
      background: background(element),
    });
    const one = (selector: string) => document.querySelector(`.markdown-body ${selector}`)!;
    const rows = [...document.querySelectorAll(".markdown-body tbody tr:not(.mdecho-comment-row)")];
    const result = {
      body: pair(one("p")),
      heading: pair(one("h2")),
      mutedHeading: pair(one("h6")),
      quote: pair(one("blockquote p")),
      link: pair(one("blockquote a")),
      tableHead: pair(one("th")),
      tokens: [...document.querySelectorAll(".markdown-body pre .line span")].map(pair),
      head: background(one("th")),
      rows: rows.map((row) => background(row.querySelector("td")!)),
      chips: rows.map((row) => background(row.querySelector("code")!)),
    };
    root.setAttribute("data-theme", original);
    return result;
  }, theme);
}

function luminance(rgb: number[]): number {
  const [r = 0, g = 0, b = 0] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast({ text, background }: { text: number[]; background: number[] }): number {
  const [light, dark] = [luminance(text), luminance(background)].sort((a, b) => b - a);
  return (light! + 0.05) / (dark! + 0.05);
}

function difference(a: number[], b: number[]): number {
  return a.reduce((total, value, index) => total + Math.abs(value - (b[index] ?? 0)), 0);
}

describe.each(["light", "dark"] as const)("色(%s)", (theme) => {
  test("文字と下地のコントラストが足りている", async () => {
    const colors = await readColors(theme);
    expect(contrast(colors.body)).toBeGreaterThanOrEqual(7);
    expect(contrast(colors.heading)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.mutedHeading)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.quote)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.link)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.tableHead)).toBeGreaterThanOrEqual(4.5);
    for (const token of colors.tokens) expect(contrast(token)).toBeGreaterThanOrEqual(3);
  });

  test("表の縞・見出し行・インラインコードを見分けられる", async () => {
    const { rows, chips, head } = await readColors(theme);
    const [odd, even] = rows as [number[], number[]];
    expect(rows).toEqual([odd, even, odd, even]);
    expect(difference(odd, even)).toBeGreaterThanOrEqual(12);
    expect(difference(head, even)).toBeGreaterThanOrEqual(12);
    for (const [index, chip] of chips.entries()) {
      expect(difference(chip, rows[index]!)).toBeGreaterThanOrEqual(12);
    }
  });
});

test("設定で色を上書きすると、本文のリンクが追従する", async () => {
  const color = await page.evaluate(() => {
    const root = document.documentElement;
    root.style.setProperty("--color-primary", "rgb(1, 2, 3)");
    const value = getComputedStyle(document.querySelector(".markdown-body blockquote a")!).color;
    root.removeAttribute("style");
    return value;
  });
  expect(color).toBe("rgb(1, 2, 3)");
});

// 本文にコメントのスロットを差し込むため、他の測定に影響しないよう最後に置く
test("表にコメントを挟んでも縞が反転しない", async () => {
  const readRows = async () => (await readColors("light")).rows;
  const before = await readRows();
  await page.locator(".markdown-body tbody tr").first().locator("td").first().dblclick();
  await page.locator(".mdecho-comment-row textarea").fill("確認用のコメント");
  await page.keyboard.press("Control+Enter");
  await page.locator(".mdecho-comment-row .mdecho-comment-view").waitFor();
  // カーソル行の下地が重なる行は比べる対象にならないので、印を外して読む
  await page.evaluate(() => {
    for (const element of document.querySelectorAll("[data-mdecho-cursor]")) {
      element.removeAttribute("data-mdecho-cursor");
    }
  });
  expect(await readRows()).toEqual(before);
});
