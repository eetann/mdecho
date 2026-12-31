/** Enterで自分の動作をする要素 */
const INTERACTIVE_SELECTOR = "a[href],button,summary,select,[role=button],[role=link]";

/** フォーカスがここにあるときのEnterは、コメントを開くのに使わない */
export function isInteractiveTarget(el: Element | null): boolean {
  return !!el?.closest(INTERACTIVE_SELECTOR);
}
