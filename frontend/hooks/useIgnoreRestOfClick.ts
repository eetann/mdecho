import { useLayoutEffect } from "react";

/**
 * 保存済みコメントをダブルクリックすると、1回目のクリックでエディタに差し替わり、
 * 2回目がその時たまたま下にある部品へ当たる(入力欄のフォーカスが外れる、単語が選ばれる、
 * 本文なら別のエディタが開くなど)。エディタを開いた後、新しいクリックが始まるまでの
 * 連打の残りは捨てる。
 */
export function useIgnoreRestOfClick() {
  useLayoutEffect(() => {
    const types = ["mousedown", "click", "dblclick"] as const;
    const stop = () => {
      for (const type of types) window.removeEventListener(type, handle, true);
    };
    function handle(event: MouseEvent) {
      // detailは連打の何回目か。キーボードで押したボタンのclickは0になる
      if (event.detail === 1) stop();
      if (event.detail <= 1) return;
      event.preventDefault();
      event.stopPropagation();
    }
    for (const type of types) window.addEventListener(type, handle, true);
    return stop;
  }, []);
}
