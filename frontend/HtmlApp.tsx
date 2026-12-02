import { useEffect, useRef } from "react";
import { ChangeBanner } from "./components/ChangeBanner.tsx";
import { FileList } from "./components/FileList.tsx";
import { HtmlCommentColumn } from "./components/HtmlCommentColumn.tsx";
import { OutdatedComments } from "./components/OutdatedComments.tsx";
import { QuoteButton } from "./components/QuoteButton.tsx";
import { SettingsDialog } from "./components/SettingsDialog.tsx";
import { Toolbar } from "./components/Toolbar.tsx";
import { useComments } from "./hooks/useComments.ts";
import { HTML_ACTIVE_ATTR, HTML_COMMENTED_ATTR, useHtmlFrame } from "./hooks/useHtmlFrame.ts";
import { useLiveReload } from "./hooks/useLiveReload.ts";
import { useReadMode } from "./hooks/useReadMode.ts";
import { useSettings } from "./hooks/useSettings.ts";
import { parseKey } from "./lib/comment-keys.ts";
import { findAnchorIndex } from "./lib/html-targets.ts";
import type { EntryFile, FileChange, MdechoSettings } from "./lib/types.ts";

/** src/server/shell.tsのHTML_FRAME_QUERYと対応する */
const HTML_FRAME_QUERY = "mdecho-frame";

/**
 * HTMLファイルを開いたときの画面。HTMLはiframeにそのまま表示してレンダリングを任せ、
 * 右の余白にコメントを並べる。Markdownと違い、行番号のガターや目次は出さない。
 */
export function HtmlApp({
  source,
  filePath,
  relPath,
  entries,
  settings,
  change,
  cliReadMode,
}: {
  source: string;
  filePath: string;
  relPath: string;
  entries: EntryFile[];
  settings: MdechoSettings;
  change: FileChange | undefined;
  cliReadMode: boolean;
}) {
  useLiveReload();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const commentsApi = useComments(relPath, filePath, source, entries);
  const settingsApi = useSettings(settings);
  const { readMode, toggleReadMode } = useReadMode(cliReadMode);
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
    const marked: Element[] = [];
    const mark = (key: string, attr: string) => {
      const el = targets[findAnchorIndex(lines, parseKey(key).startLine)]?.el;
      if (!el) return;
      el.setAttribute(attr, "");
      marked.push(el);
    };
    for (const key of commentsApi.comments.keys()) mark(key, HTML_COMMENTED_ATTR);
    if (commentsApi.activeKey) mark(commentsApi.activeKey, HTML_ACTIVE_ATTR);
    return () => {
      for (const el of marked) {
        el.removeAttribute(HTML_COMMENTED_ATTR);
        el.removeAttribute(HTML_ACTIVE_ATTR);
      }
    };
  }, [frameWindow, targets, commentsApi.comments, commentsApi.activeKey]);

  function handleQuoteClick() {
    const selected = frame.selection;
    if (!selected) return;
    frame.clearSelection();
    commentsApi.openEditor(selected.startLine, selected.endLine, 0, selected.text);
  }

  const frameSrc = `${location.pathname}?${HTML_FRAME_QUERY}=1`;

  return (
    <>
      <div className="mdecho-layout mdecho-html-layout flex h-screen flex-col gap-2 px-8 pt-4 pb-4">
        <Toolbar
          relPath={relPath}
          filePath={filePath}
          entries={entries}
          commentGroups={commentsApi.commentGroups}
          clipboardFormat={settingsApi.clipboardFormat}
          otherFileCount={commentsApi.otherFileCount}
          deleteAllComments={commentsApi.deleteAllComments}
          openSettings={settingsApi.openDialog}
          themeMode={settingsApi.themeMode}
          setThemeMode={settingsApi.setThemeMode}
          // 変更箇所へ飛ぶ操作は本文のカーソルを使うMarkdown専用
          changedLines={[]}
          change={change}
          readMode={readMode}
          toggleReadMode={toggleReadMode}
        />
        {change && <ChangeBanner change={change} changedLines={[]} />}
        <div className="flex min-h-0 flex-1 gap-4">
          <iframe
            ref={iframeRef}
            src={frameSrc}
            title={filePath}
            onLoad={frame.handleLoad}
            // HTMLが背景色を指定していないとき、ダークの配色の上で文字が読めなくならないようにする
            className="mdecho-html-frame min-w-0 flex-1 rounded-box border border-base-300 bg-white"
          />
          <div className="flex w-80 flex-none flex-col">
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
            <div className="max-h-[40%] flex-none overflow-y-auto">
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
      <FileList entries={entries} relPath={relPath} commentCounts={commentsApi.commentCounts} />
    </>
  );
}
