import { useCallback, useEffect, useRef, useState } from "react";
import { loadSidebarPinned, saveSidebarPinned } from "../lib/sidebar-store.ts";
import { useMediaQuery } from "./useMediaQuery.ts";

/** サイドバーを本文の横に並べておく余裕がある幅 */
const WIDE_MEDIA_QUERY = "(min-width: 80rem)";

// 通りすがりのカーソルでは開かず、パネルの外へ少しはみ出しただけでは閉じないようにする
const HOVER_OPEN_DELAY_MS = 120;
const HOVER_CLOSE_DELAY_MS = 300;

/** hoverはカーソルが離れたら閉じる。heldはボタンで開いたもので、外を押すかEscまで開いておく */
type Overlay = "closed" | "hover" | "held";

export interface SidebarApi {
  /** ファイル一覧か目次があって、開く中身があるか */
  hasPanel: boolean;
  /** 本文の横に並べて出しているか */
  docked: boolean;
  /** 本文に重ねて開いているか */
  overlayOpen: boolean;
  toggle: () => void;
  closeOverlay: () => void;
  hoverStart: () => void;
  hoverEnd: () => void;
}

/**
 * 左のサイドバーの開閉。
 * 広い画面では本文の横に並べておき、ボタンで畳める。畳んだときと狭い画面では、
 * カーソルを左端へ持っていくかボタンを押したときだけ、本文に重ねて開く。
 */
export function useSidebar(hasPanel: boolean): SidebarApi {
  const isWide = useMediaQuery(WIDE_MEDIA_QUERY);
  const [pinned, setPinned] = useState(loadSidebarPinned);
  const [overlay, setOverlay] = useState<Overlay>("closed");
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const docked = hasPanel && isWide && pinned;

  const closeOverlay = useCallback(() => {
    clearTimeout(timerRef.current);
    setOverlay("closed");
  }, []);

  const toggle = useCallback(() => {
    clearTimeout(timerRef.current);
    if (isWide && hasPanel) {
      saveSidebarPinned(!pinned);
      setPinned(!pinned);
      setOverlay("closed");
    } else {
      // カーソルを乗せて開いたあとに押したときは、閉じずに開いたままにする
      setOverlay((current) => (current === "held" ? "closed" : "held"));
    }
  }, [isWide, hasPanel, pinned]);

  const hoverStart = useCallback(() => {
    clearTimeout(timerRef.current);
    if (docked) return;
    timerRef.current = setTimeout(
      () => setOverlay((current) => (current === "closed" ? "hover" : current)),
      HOVER_OPEN_DELAY_MS,
    );
  }, [docked]);

  const hoverEnd = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(
      () => setOverlay((current) => (current === "hover" ? "closed" : current)),
      HOVER_CLOSE_DELAY_MS,
    );
  }, []);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  return {
    hasPanel,
    docked,
    overlayOpen: !docked && overlay !== "closed",
    toggle,
    closeOverlay,
    hoverStart,
    hoverEnd,
  };
}
