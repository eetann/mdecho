import { ChevronLeft, ChevronRight } from "lucide-react";
import { adjacentFiles } from "../lib/file-tree.ts";
import type { EntryFile } from "../lib/types.ts";

/** 長いパスは末尾のファイル名が切れるので、親ディレクトリとファイル名だけを見せる */
function shortPath(filePath: string): string {
  return filePath.split(/[\\/]/).slice(-2).join("/");
}

/** 本文の下に置く、前後のファイルへのリンク。移れる先が無ければ出さない */
export function FilePager({ entries, relPath }: { entries: EntryFile[]; relPath: string }) {
  const { previous, next } = adjacentFiles(entries, relPath);
  if (!previous && !next) return null;

  return (
    <nav
      className="mdecho-file-pager mt-8 flex items-start gap-4 border-t border-base-300 pt-4 text-sm"
      aria-label="前後のファイル"
    >
      {previous && (
        <a
          href={previous.url}
          rel="prev"
          title={previous.filePath}
          className="flex min-w-0 max-w-1/2 flex-col items-start text-base-content/80 hover:text-base-content"
        >
          <span className="flex items-center gap-1 text-xs text-base-content/75">
            <ChevronLeft className="size-3.5" />
            前のファイル
          </span>
          <span className="max-w-full truncate">{shortPath(previous.filePath)}</span>
        </a>
      )}
      {next && (
        <a
          href={next.url}
          rel="next"
          title={next.filePath}
          className="ml-auto flex min-w-0 max-w-1/2 flex-col items-end text-base-content/80 hover:text-base-content"
        >
          <span className="flex items-center gap-1 text-xs text-base-content/75">
            次のファイル
            <ChevronRight className="size-3.5" />
          </span>
          <span className="max-w-full truncate">{shortPath(next.filePath)}</span>
        </a>
      )}
    </nav>
  );
}
