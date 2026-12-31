import { useEffect, useRef } from "react";
import { ChangeBanner } from "./components/ChangeBanner.tsx";
import { FileList } from "./components/FileList.tsx";
import { HtmlCommentColumn } from "./components/HtmlCommentColumn.tsx";
import { LoadedAt } from "./components/LoadedAt.tsx";
import { OutdatedComments } from "./components/OutdatedComments.tsx";
import { QuoteButton } from "./components/QuoteButton.tsx";
import { SettingsDialog } from "./components/SettingsDialog.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { SidebarHeader, Toolbar, type ToolbarProps } from "./components/Toolbar.tsx";
import { useComments } from "./hooks/useComments.ts";
import {
  type HtmlTarget,
  addMark,
  type MarkKind,
  removeMark,
  useHtmlFrame,
} from "./hooks/useHtmlFrame.ts";
import { useLiveReload } from "./hooks/useLiveReload.ts";
import { useReadMode } from "./hooks/useReadMode.ts";
import { useSettings } from "./hooks/useSettings.ts";
import { useSidebar } from "./hooks/useSidebar.ts";
import { parseKey } from "./lib/comment-keys.ts";
import { findAnchorIndex } from "./lib/html-targets.ts";
import type { ChangedLineRange, EntryFile, FileChange, MdechoSettings } from "./lib/types.ts";

/**
 * HTMLファイルを開いたときの画面。HTMLはiframeにそのまま表示してレンダリングを任せ、
 * 右の余白にコメントを並べる。Markdownと違い、行番号のガターや目次は出さない。
 */
export function HtmlApp({
  frameSrc,
  source,
  filePath,
  relPath,
  entries,
  settings,
  changedLines,
  change,
  cliReadMode,
}: {
  /** iframeに読み込ませるURL。HTML中の相対パスが解決できるよう、ファイル本来のパスになっている */
  frameSrc: string;
  source: string;
  filePath: string;
  relPath: string;
  entries: EntryFile[];
  settings: MdechoSettings;
  changedLines: ChangedLineRange[];
  change: FileChange | undefined;
  cliReadMode: boolean;
}) {
  useLiveReload();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const commentsApi = useComments(relPath, filePath, source, entries);
  const settingsApi = useSettings(settings);
  const { readMode, toggleReadMode } = useReadMode(cliReadMode);
  // HTMLでは目次を出さないので、サイドバーに出すのはファイル一覧だけ
  const sidebar = useSidebar(entries.length > 1);
  const frame = useHtmlFrame({
    iframeRef,
    relPath,
    readMode,
    openEditor: commentsApi.openEditor,
  });
  const { targets, frameWindow } = frame;

  // コメントの付いている要素に、HTMLの中でも印を付ける
  useEffect(() => {
    if (!frameWindow) return;
    const lines = targets.map((t) => t.line);
    const marked: { target: HtmlTarget; kind: MarkKind }[] = [];
    const mark = (key: string, kind: MarkKind) => {
      const target = targets[findAnchorIndex(lines, parseKey(key).startLine)];
      if (!target) return;
      addMark(target, kind);
      marked.push({ target, kind });
    };
    for (const key of commentsApi.comments.keys()) mark(key, "commented");
    if (commentsApi.activeKey) mark(commentsApi.activeKey, "active");
    return () => {
      for (const { target, kind } of marked) removeMark(target, kind);
    };
  }, [frameWindow, targets, commentsApi.comments, commentsApi.activeKey]);

  function handleQuoteClick() {
    const selected = frame.selection;
    if (!selected) return;
    frame.clearSelection();
    commentsApi.openEditor(selected.startLine, selected.endLine, 0, selected.text);
  }

  // サイドバーの一番上か、画面の上端のどちらか片方に出す
  const toolbarProps: ToolbarProps = {
    relPath,
    filePath,
    commentGroups: commentsApi.commentGroups,
    clipboardFormat: settingsApi.clipboardFormat,
    otherFileCount: commentsApi.otherFileCount,
    // 変更箇所へ飛ぶ操作は本文のカーソルを使うMarkdown専用
    changedLines: [],
    change,
  };

  return (
    <>
      <div className="mdecho-layout mdecho-html-layout flex h-screen flex-col">
        {!sidebar.docked && <Toolbar {...toolbarProps} toggleSidebar={sidebar.toggle} fullWidth />}
        {change ? (
          <div className="px-3 pt-3">
            <ChangeBanner change={change} changeCount={changedLines.length} />
          </div>
        ) : (
          <LoadedAt className="border-b border-base-300 px-3 py-1 text-right" />
        )}
        <div className="flex min-h-0 flex-1">
          <iframe
            ref={iframeRef}
            src={frameSrc}
            title={filePath}
            onLoad={frame.handleLoad}
            // HTMLが背景色を指定していないとき、ダークの配色の上で文字が読めなくならないようにする
            className="mdecho-html-frame min-w-0 flex-1 border-r border-base-300 bg-white"
          />
          <div className="flex w-80 flex-none flex-col max-lg:w-60">
            <HtmlCommentColumn
              frameWindow={frameWindow}
              targets={targets}
              layoutVersion={frame.layoutVersion}
              comments={commentsApi.comments}
              editing={commentsApi.editing}
              pendingQuote={commentsApi.pendingQuote}
              activeKey={commentsApi.activeKey}
              readMode={readMode}
              openEditor={commentsApi.openEditor}
              activateEditor={commentsApi.activateEditor}
              cancelEditing={commentsApi.cancelEditing}
              save={commentsApi.save}
              deleteComment={commentsApi.deleteComment}
              focusLine={frame.setCursorByLine}
            />
            <div className="mdecho-html-outdated max-h-[40%] flex-none overflow-y-auto px-3">
              <OutdatedComments
                comments={commentsApi.outdatedComments}
                clearOutdated={commentsApi.clearOutdatedComments}
              />
            </div>
          </div>
        </div>
        <SettingsDialog settings={settingsApi} />
      </div>
      <QuoteButton anchorRect={frame.selection?.rect ?? null} onClick={handleQuoteClick} />
      <Sidebar
        sidebar={sidebar}
        relPath={relPath}
        entries={entries}
        commentCount={commentsApi.commentGroups.reduce(
          (total, group) => total + Array.from(group.comments).length,
          0,
        )}
        otherFileCount={commentsApi.otherFileCount}
        deleteAllComments={commentsApi.deleteAllComments}
        readMode={readMode}
        toggleReadMode={toggleReadMode}
        themeMode={settingsApi.themeMode}
        setThemeMode={settingsApi.setThemeMode}
        openSettings={settingsApi.openDialog}
      >
        {sidebar.docked && <SidebarHeader {...toolbarProps} />}
        <FileList entries={entries} relPath={relPath} commentCounts={commentsApi.commentCounts} />
      </Sidebar>
    </>
  );
}
