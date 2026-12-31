import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useCommentSlots } from "../hooks/useCommentSlots.ts";
import type { PendingQuote } from "../hooks/useComments.ts";
import { useCursorLine } from "../hooks/useCursorLine.tsx";
import { parseKey } from "../lib/comment-keys.ts";
import { isInteractiveTarget } from "../lib/interactive-target.ts";
import { getOpenTableModal, isDialogOpen } from "../lib/modal.ts";
import type { Comment } from "../lib/types.ts";
import { CommentSlot } from "./CommentSlot.tsx";
import { QuoteButton } from "./QuoteButton.tsx";

const UI_SELECTORS = [
  ".mdecho-comment-editor",
  ".mdecho-toolbar",
  ".mdecho-reply-button",
  ".mdecho-line-number-gutter",
  ".mdecho-sidebar",
  ".mdecho-col-resizer",
  ".mdecho-outdated-comments",
  ".mdecho-section-toggle",
];

interface PendingSelection {
  startLine: number;
  endLine: number;
  sentenceIndex: number;
  endTarget: Element;
  text: string;
  rect: DOMRect;
}

function isEditableTarget(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    (el as HTMLElement).isContentEditable
  );
}

function isUiTarget(el: Element | null): boolean {
  if (!el) return true;
  return UI_SELECTORS.some((selector) => el.closest(selector) !== null);
}

function hasActiveTextSelection(): boolean {
  const selection = window.getSelection();
  return !!selection && !selection.isCollapsed && selection.toString().trim() !== "";
}

export function CommentLayer({
  comments,
  editing,
  pendingQuote,
  openEditor,
  activateEditor,
  cancelEditing,
  save,
  deleteComment,
  readMode,
}: {
  comments: Map<string, Comment>;
  editing: Map<string, string>;
  pendingQuote: PendingQuote | null;
  openEditor: (
    startLine: number,
    endLine: number,
    sentenceIndex?: number,
    selectedText?: string,
  ) => void;
  activateEditor: (key: string) => void;
  cancelEditing: (key: string) => void;
  save: (key: string, text: string) => void;
  deleteComment: (key: string) => void;
  /** 読み取りモード中は、コメントを書き始める操作をすべて止める */
  readMode: boolean;
}) {
  const cursor = useCursorLine();

  const visibleKeys = useMemo(() => {
    const keys = new Set(comments.keys());
    for (const key of editing.keys()) keys.add(key);
    return Array.from(keys);
  }, [comments, editing]);

  const contentHosts = useCommentSlots(
    visibleKeys,
    cursor.getTargetByLineAndSentence,
    cursor.targets,
  );

  const [pendingSelection, setPendingSelection] = useState<PendingSelection | null>(null);

  useEffect(() => {
    function handleDocumentClick(event: MouseEvent) {
      const eventTarget = event.target as Element | null;

      const viewEl = eventTarget?.closest(".mdecho-comment-view");
      if (viewEl) {
        if (readMode || hasActiveTextSelection()) return;
        const slot = viewEl.closest("[data-mdecho-comment-slot]");
        const key = slot?.getAttribute("data-mdecho-comment-slot");
        if (!key) return;
        const { startLine, endLine, sentenceIndex } = parseKey(key);
        const target = cursor.getTargetByLineAndSentence(endLine, sentenceIndex);
        if (target) openEditor(startLine, endLine, sentenceIndex);
        return;
      }

      if (isUiTarget(eventTarget)) return;

      // 本文のシングルクリックではエディタを開かない(テキスト選択を邪魔しないため)。
      // カーソル位置だけ合わせて、Enterやダブルクリックでコメントを開始できるようにする。
      const target = cursor.getTargetForElement(eventTarget);
      if (target) cursor.setCursorToElement(target);
    }

    function handleDocumentDoubleClick(event: MouseEvent) {
      // 読み取りモードでは、ブラウザ標準の単語選択をそのまま残してコピーできるようにする
      if (readMode) return;
      const eventTarget = event.target as Element | null;
      if (eventTarget?.closest(".mdecho-comment-view")) return;
      if (isUiTarget(eventTarget)) return;

      const target = cursor.getTargetForElement(eventTarget);
      if (!target) return;

      // ダブルクリックで選択された単語は、行全体へのコメントを開く前に解除する。
      window.getSelection()?.removeAllRanges();
      setPendingSelection(null);

      cursor.setCursorToElement(target);
      const line = Number(target.getAttribute("data-line"));
      const sentenceIndex = cursor.getSentenceIndex(target);
      openEditor(line, line, sentenceIndex);
    }

    function handleGlobalKeydown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(document.activeElement)) return;
      if (isDialogOpen()) return;
      if (event.key !== "Enter") return;
      if (readMode || isInteractiveTarget(document.activeElement)) return;
      const target = cursor.getCurrentTarget();
      if (!target) return;
      // 表の拡大中は、その表の行にだけ反応する。外の行はモーダルの裏でエディタが開くだけになる。
      const tableModal = getOpenTableModal();
      if (tableModal && !tableModal.contains(target)) return;
      event.preventDefault();
      const line = Number(target.getAttribute("data-line"));
      const sentenceIndex = cursor.getSentenceIndex(target);
      openEditor(line, line, sentenceIndex);
    }

    function handleSelectionChange() {
      if (readMode) {
        setPendingSelection(null);
        return;
      }
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        setPendingSelection(null);
        return;
      }
      const text = selection.toString();
      if (text.trim() === "") {
        setPendingSelection(null);
        return;
      }

      const range = selection.getRangeAt(0);
      const startEl =
        range.startContainer.nodeType === Node.TEXT_NODE
          ? range.startContainer.parentElement
          : (range.startContainer as Element);
      const endEl =
        range.endContainer.nodeType === Node.TEXT_NODE
          ? range.endContainer.parentElement
          : (range.endContainer as Element);

      const startTarget = cursor.getTargetForElement(startEl);
      const endTarget = cursor.getTargetForElement(endEl);
      if (!startTarget || !endTarget) {
        setPendingSelection(null);
        return;
      }

      const startLine = Number(startTarget.getAttribute("data-line"));
      const endLine = Number(
        endTarget.getAttribute("data-line-end") ?? endTarget.getAttribute("data-line"),
      );
      const sentenceIndex = cursor.getSentenceIndex(endTarget);
      const rect = range.getBoundingClientRect();

      setPendingSelection({ startLine, endLine, sentenceIndex, endTarget, text, rect });
    }

    document.addEventListener("click", handleDocumentClick);
    document.addEventListener("dblclick", handleDocumentDoubleClick);
    document.addEventListener("keydown", handleGlobalKeydown);
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => {
      document.removeEventListener("click", handleDocumentClick);
      document.removeEventListener("dblclick", handleDocumentDoubleClick);
      document.removeEventListener("keydown", handleGlobalKeydown);
      document.removeEventListener("selectionchange", handleSelectionChange);
    };
  }, [cursor, openEditor, readMode]);

  // 選択したままモードを切り替えたときに、引用ボタンが出しっぱなしにならないようにする
  const [prevReadMode, setPrevReadMode] = useState(readMode);
  if (readMode !== prevReadMode) {
    setPrevReadMode(readMode);
    if (readMode) setPendingSelection(null);
  }

  function handleQuoteClick() {
    if (!pendingSelection) return;
    const { startLine, endLine, sentenceIndex, text } = pendingSelection;
    setPendingSelection(null);
    window.getSelection()?.removeAllRanges();
    openEditor(startLine, endLine, sentenceIndex, text);
  }

  return (
    <>
      {Array.from(contentHosts.entries()).map(([key, host]) =>
        createPortal(
          <CommentSlot
            commentKey={key}
            comment={comments.get(key)}
            editingInitialText={editing.get(key)}
            pendingQuote={pendingQuote}
            onSave={(text) => save(key, text)}
            onCancel={() => cancelEditing(key)}
            onDelete={() => deleteComment(key)}
            onFocus={() => activateEditor(key)}
          />,
          host,
          key,
        ),
      )}
      <QuoteButton anchorRect={pendingSelection?.rect ?? null} onClick={handleQuoteClick} />
    </>
  );
}
