// サイドバーの幅と、出しておくかどうかは見る人の好みなので、このブラウザに覚えておく。
// ファイルを切り替えるとページごと読み込み直すため、覚えておかないとそのたびに戻ってしまう。
const WIDTH_KEY = "mdecho:sidebar-width";
const PINNED_KEY = "mdecho:sidebar-pinned";

/** 既定の幅(px)。左端のアイコンの列は含まない */
export const DEFAULT_SIDEBAR_WIDTH = 272;
export const MIN_SIDEBAR_WIDTH = 180;
/** 本文を潰しきらないよう、画面幅に対する割合でも上限を設ける */
const MAX_SIDEBAR_WIDTH = 640;
const MAX_DOCKED_RATIO = 0.4;
/** 本文に重ねて開いているあいだは本文の幅を奪わないので、広めまで許す */
const MAX_OVERLAY_RATIO = 0.75;

export function clampSidebarWidth(width: number, viewportWidth: number, docked: boolean): number {
  const ratio = docked ? MAX_DOCKED_RATIO : MAX_OVERLAY_RATIO;
  const max = Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, viewportWidth * ratio));
  return Math.round(Math.min(max, Math.max(MIN_SIDEBAR_WIDTH, width)));
}

export function loadSidebarWidth(): number {
  try {
    const raw = localStorage.getItem(WIDTH_KEY);
    if (raw === null) return DEFAULT_SIDEBAR_WIDTH;
    const value = Number(raw);
    return Number.isFinite(value) ? value : DEFAULT_SIDEBAR_WIDTH;
  } catch {
    return DEFAULT_SIDEBAR_WIDTH;
  }
}

export function saveSidebarWidth(width: number): void {
  try {
    localStorage.setItem(WIDTH_KEY, String(width));
  } catch {
    // localStorageが使えない環境では覚えないだけ
  }
}

/** 広い画面でサイドバーを出しておくか。畳んだことが無ければ出しておく */
export function loadSidebarPinned(): boolean {
  try {
    return localStorage.getItem(PINNED_KEY) !== "false";
  } catch {
    return true;
  }
}

export function saveSidebarPinned(pinned: boolean): void {
  try {
    localStorage.setItem(PINNED_KEY, String(pinned));
  } catch {
    // localStorageが使えない環境では覚えないだけ
  }
}
