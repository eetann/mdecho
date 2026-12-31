import { useRef } from "react";
import { MarkdownChangeBanner } from "./components/ChangeBanner.tsx";
import { CodeCopyButtons } from "./components/CodeCopyButtons.tsx";
import { CommentLayer } from "./components/CommentLayer.tsx";
import { FileList } from "./components/FileList.tsx";
import { FilePager } from "./components/FilePager.tsx";
import { LineNumberGutter } from "./components/LineNumberGutter.tsx";
import { LinkChoiceDialog } from "./components/LinkChoiceDialog.tsx";
import { LoadedAt } from "./components/LoadedAt.tsx";
import { MarkdownBody } from "./components/MarkdownBody.tsx";
import { OutdatedComments } from "./components/OutdatedComments.tsx";
import { TableOfContents } from "./components/TableOfContents.tsx";
import { TableTools } from "./components/TableTools.tsx";
import { TaskError } from "./components/TaskError.tsx";
import { SectionToggles } from "./components/SectionToggles.tsx";
import { SettingsDialog } from "./components/SettingsDialog.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { SidebarHeader, Toolbar, type ToolbarProps } from "./components/Toolbar.tsx";
import { useCodeBlocks } from "./hooks/useCodeBlocks.ts";
import { useComments } from "./hooks/useComments.ts";
import { CursorLineProvider } from "./hooks/useCursorLine.tsx";
import { useLiveReload } from "./hooks/useLiveReload.ts";
import { useMermaid } from "./hooks/useMermaid.ts";
import { useReadMode } from "./hooks/useReadMode.ts";
import { useShowDeleted } from "./hooks/useShowDeleted.ts";
import { useSettings } from "./hooks/useSettings.ts";
import { useSidebar } from "./hooks/useSidebar.ts";
import { useTableTools } from "./hooks/useTableTools.ts";
import { useTaskCheckboxes } from "./hooks/useTaskCheckboxes.ts";
import type {
  ChangedLineRange,
  DeletedBlock,
  EntryFile,
  FileChange,
  MdechoSettings,
} from "./lib/types.ts";

/** 目次に載る見出しがあるか。無ければサイドバーに出すものが無い */
const HEADING_PATTERN = /<h[1-6][\s>]/;

export function App({
  bodyHtml,
  source,
  sourceHash,
  filePath,
  relPath,
  entries,
  settings,
  changedLines,
  deletions,
  change,
  cliReadMode,
}: {
  bodyHtml: string;
  source: string;
  sourceHash: string;
  filePath: string;
  relPath: string;
  entries: EntryFile[];
  settings: MdechoSettings;
  changedLines: ChangedLineRange[];
  deletions: readonly DeletedBlock[];
  /** 表示中のファイルの`--git`のbaseからの変わり方。`--git`でなければ無い */
  change: FileChange | undefined;
  /** `--read`で起動したか。まだ画面で切り替えていなければ、これで読み取りモードを始める */
  cliReadMode: boolean;
}) {
  useLiveReload();
  const markdownBodyRef = useRef<HTMLElement | null>(null);
  const commentsApi = useComments(relPath, filePath, source, entries);
  const tasks = useTaskCheckboxes(markdownBodyRef, bodyHtml, {
    sourceHash,
    hasOpenEditor: commentsApi.editing.size > 0,
    applySource: commentsApi.applySource,
  });
  const tables = useTableTools(markdownBodyRef, bodyHtml);
  const codeBlocks = useCodeBlocks(markdownBodyRef, bodyHtml, relPath);
  const settingsApi = useSettings(settings);
  const { readMode, toggleReadMode } = useReadMode(cliReadMode);
  const { showDeleted, toggleShowDeleted } = useShowDeleted();
  const sidebar = useSidebar(entries.length > 1 || HEADING_PATTERN.test(bodyHtml));
  // 図の色はmermaid側のテーマが持っているので、本文の配色に合わせて描き直す
  useMermaid(markdownBodyRef, bodyHtml, settingsApi.resolvedTheme);

  // サイドバーの一番上か、画面の上端のどちらか片方に出す
  const toolbarProps: ToolbarProps = {
    relPath,
    filePath,
    commentGroups: commentsApi.commentGroups,
    clipboardFormat: settingsApi.clipboardFormat,
    otherFileCount: commentsApi.otherFileCount,
    changedLines,
    change,
  };

  return (
    <CursorLineProvider markdownBodyRef={markdownBodyRef} relPath={relPath} deletions={deletions}>
      {/* サイドバーは fixed なので場所を取らない。その分の幅をここで空け、残った幅の中で
          本文を中央寄せして左右の余白を揃える(余白の取り方はstyles.css)。 */}
      <div className="mdecho-layout" data-mdecho-hide-deleted={showDeleted ? undefined : ""}>
        {!sidebar.docked && <Toolbar {...toolbarProps} toggleSidebar={sidebar.toggle} />}
        <div className="mdecho-page mx-auto w-full max-w-[var(--mdecho-content-width)] p-8 max-md:px-3">
          {change ? (
            <MarkdownChangeBanner
              change={change}
              changedLines={changedLines}
              deletedToggle={
                deletions.length > 0 ? { shown: showDeleted, toggle: toggleShowDeleted } : undefined
              }
            />
          ) : (
            <LoadedAt className="mb-4 text-right" />
          )}
          <div className="mdecho-content mb-1 flex">
            <LineNumberGutter
              markdownBodyRef={markdownBodyRef}
              openEditor={commentsApi.openEditor}
              comments={commentsApi.comments}
              editing={commentsApi.editing}
              activeKey={commentsApi.activeKey}
              changedLines={changedLines}
              readMode={readMode}
            />
            <MarkdownBody ref={markdownBodyRef} html={bodyHtml} />
          </div>
          <CommentLayer
            comments={commentsApi.comments}
            editing={commentsApi.editing}
            pendingQuote={commentsApi.pendingQuote}
            openEditor={commentsApi.openEditor}
            activateEditor={commentsApi.activateEditor}
            cancelEditing={commentsApi.cancelEditing}
            save={commentsApi.save}
            deleteComment={commentsApi.deleteComment}
            readMode={readMode}
          />
          <SectionToggles
            markdownBodyRef={markdownBodyRef}
            relPath={relPath}
            comments={commentsApi.comments}
          />
          <OutdatedComments
            comments={commentsApi.outdatedComments}
            clearOutdated={commentsApi.clearOutdatedComments}
          />
          <FilePager entries={entries} relPath={relPath} />
          <TableTools tables={tables} />
          <CodeCopyButtons codeBlocks={codeBlocks} />
          <TaskError error={tasks.error} onClose={tasks.clearError} />
          <SettingsDialog settings={settingsApi} />
          <LinkChoiceDialog markdownBodyRef={markdownBodyRef} />
        </div>
      </div>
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
        <TableOfContents onSelect={sidebar.closeOverlay} />
      </Sidebar>
    </CursorLineProvider>
  );
}
