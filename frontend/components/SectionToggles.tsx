import { ChevronDown, ChevronRight } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useCursorLine } from "../hooks/useCursorLine.tsx";
import { parseKey } from "../lib/comment-keys.ts";
import { FOLD_EVENT, listSections, type Section, setFolded } from "../lib/section-fold.ts";
import type { Comment } from "../lib/types.ts";

/** h2の見出しに、節を畳むボタンを載せる。畳んでいる間は、中のコメントの件数も出す */
export function SectionToggles({
  markdownBodyRef,
  relPath,
  comments,
}: {
  markdownBodyRef: RefObject<HTMLElement | null>;
  relPath: string;
  comments: Map<string, Comment>;
}) {
  const { targets, getTargetByLineAndSentence } = useCursorLine();
  // 開閉の状態はDOMのhiddenが持つので、変わったら描き直すだけにする
  const [, setVersion] = useState(0);
  useEffect(() => {
    const update = () => setVersion((version) => version + 1);
    document.addEventListener(FOLD_EVENT, update);
    return () => document.removeEventListener(FOLD_EVENT, update);
  }, []);

  // 節はカーソルの行(targets)を集めるときに作られるので、揃ってから読む
  const [sections, setSections] = useState<Section[]>([]);
  useLayoutEffect(() => {
    const root = markdownBodyRef.current;
    // oxlint-disable-next-line react/set-state-in-effect -- portalの差し込み先は、本文のDOMを包んだ後でないと読めない
    setSections(root && targets.length > 0 ? listSections(root) : []);
  }, [markdownBodyRef, targets]);

  const commentTargets = Array.from(comments.keys(), (key) => {
    const { endLine, sentenceIndex } = parseKey(key);
    return getTargetByLineAndSentence(endLine, sentenceIndex);
  });

  return sections.map((section) => {
    const folded = section.body.hidden;
    const count = folded
      ? commentTargets.filter((target) => target && section.body.contains(target)).length
      : 0;
    const label = folded ? "このセクションを開く" : "このセクションを畳む";
    const Icon = folded ? ChevronRight : ChevronDown;
    return createPortal(
      <button
        type="button"
        className="mdecho-section-toggle"
        aria-expanded={!folded}
        aria-label={count > 0 ? `${label}(コメント${count}件)` : label}
        title={label}
        data-comment-count={count > 0 ? count : undefined}
        // クリックでフォーカスが残ると、次のEnterがコメントではなく開閉になる
        onMouseDown={(event) => event.preventDefault()}
        // documentで聞いているEnter(コメントを開く)に取られないようにする
        onKeyDown={(event) => {
          if (event.key === "Enter") event.stopPropagation();
        }}
        onClick={() => setFolded(section, relPath, !folded)}
      >
        <Icon className="size-4" />
      </button>,
      section.toggleHost,
      section.key,
    );
  });
}
