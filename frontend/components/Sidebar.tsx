import {
  BookOpen,
  House,
  Keyboard,
  MessageSquare,
  Monitor,
  Moon,
  PanelLeft,
  Settings,
  Sun,
  Trash2,
} from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ThemeMode } from "../../src/styles/theme.ts";
import type { SidebarApi } from "../hooks/useSidebar.ts";
import {
  clampSidebarWidth,
  DEFAULT_SIDEBAR_WIDTH,
  loadSidebarWidth,
  MIN_SIDEBAR_WIDTH,
  saveSidebarWidth,
} from "../lib/sidebar-store.ts";
import type { EntryFile } from "../lib/types.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { KeyboardHelpDialog } from "./KeyboardHelpDialog.tsx";

/** ボタンを押すたびにこの順で巡回する。設定モーダルの「配色」も同じ並び。 */
export const THEME_MODE_ORDER: ThemeMode[] = ["system", "light", "dark"];

export const THEME_MODE_LABELS: Record<ThemeMode, string> = {
  system: "OSに合わせる",
  light: "ライト",
  dark: "ダーク",
};

const THEME_MODE_ICONS: Record<ThemeMode, typeof Monitor> = {
  system: Monitor,
  light: Sun,
  dark: Moon,
};

function nextThemeMode(mode: ThemeMode): ThemeMode {
  const index = THEME_MODE_ORDER.indexOf(mode);
  return THEME_MODE_ORDER[(index + 1) % THEME_MODE_ORDER.length] ?? "system";
}

const RAIL_BUTTON_CLASS =
  "mdecho-rail-button flex h-12 w-full flex-none cursor-pointer items-center justify-center border-l-3 border-transparent text-lg transition-colors hover:bg-neutral-content/15 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-neutral-content disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent";

/**
 * 画面の左端に置く、アイコンの列と、その隣のパネル(ファイル一覧と目次)。
 * コピーと変更箇所の移動は、出しておけるときだけパネルの一番上に入れる(SidebarHeader)。
 */
export function Sidebar({
  sidebar,
  relPath,
  entries,
  commentCount,
  otherFileCount,
  deleteAllComments,
  readMode,
  toggleReadMode,
  themeMode,
  setThemeMode,
  openSettings,
  children,
}: {
  sidebar: SidebarApi;
  relPath: string;
  entries: EntryFile[];
  /** 削除の対象になる、全ファイルのコメント数 */
  commentCount: number;
  otherFileCount: number;
  deleteAllComments: () => void;
  readMode: boolean;
  toggleReadMode: () => void;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  openSettings: () => void;
  /** パネルの中身 */
  children: ReactNode;
}) {
  const { hasPanel, docked, overlayOpen, closeOverlay } = sidebar;
  const asideRef = useRef<HTMLElement>(null);
  const [confirmingDeleteAll, setConfirmingDeleteAll] = useState(false);
  const [keyboardHelpOpen, setKeyboardHelpOpen] = useState(false);
  const [entry] = entries;
  const entryRelPath = entry?.relPath ?? "";
  const isEntry = relPath === entryRelPath;
  const ThemeIcon = THEME_MODE_ICONS[themeMode];
  const ReadModeIcon = readMode ? BookOpen : MessageSquare;
  const panelOpen = hasPanel && (docked || overlayOpen);

  // 重ねて開いたサイドバーは、Escか外を押したら閉じる
  useEffect(() => {
    if (!overlayOpen) return;
    function handleKeydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.key !== "Escape") return;
      event.preventDefault();
      closeOverlay();
    }
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Element;
      // 開閉のボタン自身は、押したときの処理に任せる
      if (asideRef.current?.contains(target) || target.closest(".mdecho-sidebar-toggle")) return;
      closeOverlay();
    }
    // iframeの中を押してもこの文書にはイベントが来ないので、フォーカスが移ったことで気づく
    function handleBlur() {
      if (document.activeElement?.tagName === "IFRAME") closeOverlay();
    }
    document.addEventListener("keydown", handleKeydown);
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("blur", handleBlur);
    return () => {
      document.removeEventListener("keydown", handleKeydown);
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("blur", handleBlur);
    };
  }, [overlayOpen, closeOverlay]);

  const toggleLabel = docked
    ? "サイドバーを畳む"
    : overlayOpen
      ? "サイドバーを出しておく"
      : "サイドバーを開く";

  return (
    <>
      <aside
        ref={asideRef}
        className="mdecho-sidebar fixed inset-y-0 left-0 z-30"
        data-docked={docked ? "" : undefined}
        data-open={overlayOpen ? "" : undefined}
        onPointerEnter={(event) => {
          // 指で触れただけでは開かない。本文を選択しながら左端へ来たときも邪魔しない
          if (event.pointerType === "mouse" && event.buttons === 0) sidebar.hoverStart();
        }}
        onPointerOver={(event) => {
          // 畳むボタンを押した直後はカーソルがもう列の上にいて、onPointerEnterは来ない。
          // ボタンから少し動かせば開くようにする(ボタンの上にいるあいだは、畳んだままにしておく)
          if (overlayOpen || event.pointerType !== "mouse" || event.buttons !== 0) return;
          if ((event.target as Element).closest(".mdecho-sidebar-toggle")) return;
          sidebar.hoverStart();
        }}
        onPointerLeave={sidebar.hoverEnd}
      >
        <div className="mdecho-rail flex h-full w-(--mdecho-rail-width) flex-col overflow-y-auto bg-neutral text-neutral-content">
          {hasPanel && (
            <button
              type="button"
              className={`mdecho-sidebar-toggle ${RAIL_BUTTON_CLASS}`}
              aria-label={toggleLabel}
              aria-expanded={panelOpen}
              title={toggleLabel}
              onClick={sidebar.toggle}
            >
              <PanelLeft className="size-[1.1em]" />
            </button>
          )}
          {/* 複数のファイルを指定したときは、戻る先もファイル一覧から選ぶ */}
          {entries.length < 2 &&
            !isEntry && (
              // ドキュメント内のリンクを辿った先から、`-f`で開いたファイルへ一度で戻れるようにする
              <a
                href="/"
                id="mdecho-home-link"
                className={RAIL_BUTTON_CLASS}
                aria-label="entry file"
                title={`${entryRelPath} に戻る`}
              >
                <House className="size-[1.1em]" />
              </a>
            )}
          {/* 配色ボタンと同じく、いまの状態をアイコンで、押すとどうなるかをtitleで伝える。 */}
          <button
            type="button"
            id="mdecho-read-mode-button"
            className={`${RAIL_BUTTON_CLASS} ${readMode ? "border-l-neutral-content! bg-neutral-content/15" : ""}`}
            aria-label="read mode"
            aria-pressed={readMode}
            title={
              readMode
                ? "読み取りモード: ダブルクリックで単語を選べます(押すとコメントモードへ / r)"
                : "コメントモード: ダブルクリックやEnterでコメントを書けます(押すと読み取りモードへ / r)"
            }
            onClick={toggleReadMode}
          >
            <ReadModeIcon className="size-[1.1em]" />
          </button>
          <button
            type="button"
            id="mdecho-delete-all-button"
            className={RAIL_BUTTON_CLASS}
            aria-label="delete all comments"
            disabled={commentCount === 0}
            title={
              otherFileCount === 0
                ? "すべてのコメントを削除"
                : `すべてのコメントを削除(他のファイルの${otherFileCount}件を含む)`
            }
            onClick={() => setConfirmingDeleteAll(true)}
          >
            <Trash2 className="size-[1.1em]" />
          </button>
          {/* 1クリックで切り替えたいので、3つの状態を巡回するボタンにする。
              いま何が選ばれているかはアイコンで、次に何になるかはtitleで伝える。 */}
          <button
            type="button"
            id="mdecho-theme-button"
            className={`${RAIL_BUTTON_CLASS} mt-auto`}
            aria-label={`color theme: ${themeMode}`}
            title={`配色: ${THEME_MODE_LABELS[themeMode]}(押すと${THEME_MODE_LABELS[nextThemeMode(themeMode)]}へ)`}
            onClick={() => setThemeMode(nextThemeMode(themeMode))}
          >
            <ThemeIcon className="size-[1.1em]" />
          </button>
          <button
            type="button"
            id="mdecho-keyboard-help-button"
            className={RAIL_BUTTON_CLASS}
            aria-label="keyboard shortcuts"
            title="キーボード操作"
            onClick={() => setKeyboardHelpOpen(true)}
          >
            <Keyboard className="size-[1.1em]" />
          </button>
          <button
            type="button"
            id="mdecho-settings-button"
            className={RAIL_BUTTON_CLASS}
            aria-label="settings"
            title="設定"
            onClick={openSettings}
          >
            <Settings className="size-[1.1em]" />
          </button>
        </div>
        {hasPanel && (
          <div
            className={`mdecho-sidebar-panel absolute inset-y-0 left-full flex w-(--mdecho-sidebar-width) flex-col border-r border-base-300 bg-(--mdecho-panel) ${
              panelOpen ? "" : "invisible"
            } ${docked ? "" : "shadow-xl"}`}
          >
            {children}
            <SidebarResizer docked={docked} />
          </div>
        )}
      </aside>
      <KeyboardHelpDialog open={keyboardHelpOpen} onClose={() => setKeyboardHelpOpen(false)} />
      <ConfirmDialog
        open={confirmingDeleteAll}
        message={
          otherFileCount === 0
            ? "すべてのコメントを削除しますか?"
            : `他のファイルの${otherFileCount}件を含む、${commentCount}件のコメントを削除しますか?`
        }
        onConfirm={() => {
          setConfirmingDeleteAll(false);
          deleteAllComments();
        }}
        onCancel={() => setConfirmingDeleteAll(false)}
      />
    </>
  );
}

/** サイドバーと本文の境界。ドラッグか矢印キーで動かし、ダブルクリックで既定の幅に戻す */
function SidebarResizer({ docked }: { docked: boolean }) {
  const [width, setWidth] = useState(() =>
    clampSidebarWidth(loadSidebarWidth(), window.innerWidth, docked),
  );
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  // 幅をレイアウト側(本文の左の余白)と共有する
  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--mdecho-sidebar-width", `${width}px`);
  }, [width]);

  // ドラッグ中はポインタが境界から外れてもカーソルを保ち、本文の文字が選択されないようにする
  useEffect(() => {
    if (!dragging) return;
    const { style } = document.body;
    const previous = { cursor: style.cursor, userSelect: style.userSelect };
    style.cursor = "col-resize";
    style.userSelect = "none";
    return () => {
      style.cursor = previous.cursor;
      style.userSelect = previous.userSelect;
    };
  }, [dragging]);

  function resize(next: number): void {
    const clamped = clampSidebarWidth(next, window.innerWidth, docked);
    setWidth(clamped);
    saveSidebarWidth(clamped);
  }
  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { startX: event.clientX, startWidth: width };
    setDragging(true);
  }
  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (drag) resize(drag.startWidth + event.clientX - drag.startX);
  }
  function handleDragEnd() {
    dragRef.current = null;
    setDragging(false);
  }
  function handleKeydown(event: React.KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 64 : 16;
    if (event.key === "ArrowLeft") resize(width - step);
    else if (event.key === "ArrowRight") resize(width + step);
    else if (event.key === "Home") resize(DEFAULT_SIDEBAR_WIDTH);
    else return;
    event.preventDefault();
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="サイドバーの幅"
      aria-valuenow={width}
      aria-valuemin={MIN_SIDEBAR_WIDTH}
      tabIndex={0}
      title="ドラッグで幅を変更(ダブルクリックで元に戻す)"
      className="mdecho-sidebar-resizer group absolute inset-y-0 -right-1.5 flex w-3 cursor-col-resize touch-none justify-center outline-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handleDragEnd}
      onPointerCancel={handleDragEnd}
      onDoubleClick={() => resize(DEFAULT_SIDEBAR_WIDTH)}
      onKeyDown={handleKeydown}
    >
      <div
        className={`h-full w-0.75 transition-colors ${
          dragging ? "bg-primary" : "group-hover:bg-primary/60 group-focus-visible:bg-primary"
        }`}
      />
    </div>
  );
}
