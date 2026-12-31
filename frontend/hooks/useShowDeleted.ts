import { useCallback, useLayoutEffect, useState } from "react";
import { CODE_EVENT } from "../lib/code-block.ts";

// 読み取りモードと同じく読む人の都合なので、このブラウザに覚えておく。
const STORAGE_KEY = "mdecho:show-deleted";

function loadShowDeleted(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

/** `--git`のbaseから削除された行を本文に出すか。既定は出す */
export function useShowDeleted(): { showDeleted: boolean; toggleShowDeleted: () => void } {
  const [showDeleted, setShowDeleted] = useState(loadShowDeleted);

  const toggleShowDeleted = useCallback(() => {
    setShowDeleted((current) => {
      try {
        localStorage.setItem(STORAGE_KEY, String(!current));
      } catch {
        // localStorageが使えない環境では覚えないだけ
      }
      return !current;
    });
  }, []);

  // 行の位置が動くので、ガターなどに測り直してもらう
  useLayoutEffect(() => {
    document.dispatchEvent(new CustomEvent(CODE_EVENT));
  }, [showDeleted]);

  return { showDeleted, toggleShowDeleted };
}
