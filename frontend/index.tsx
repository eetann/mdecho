import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { HtmlApp } from "./HtmlApp.tsx";
import type { MdechoInitialData } from "./lib/types.ts";

function readInitialData(): MdechoInitialData {
  const el = document.getElementById("mdecho-data");
  if (!el?.textContent) {
    throw new Error("mdecho-data element not found");
  }
  return JSON.parse(el.textContent) as MdechoInitialData;
}

const data = readInitialData();
const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("root element not found");
}

// HTMLの中のリンクやJSでiframeがmdechoの画面へ移ると、画面が入れ子になる。
// そうなったら外側ごとその画面へ移る。
if (window.top && window.top !== window.self) {
  window.top.location.href = location.href;
}

createRoot(rootEl).render(
  data.kind === "html" ? (
    <HtmlApp
      frameSrc={data.frameSrc ?? `${location.pathname}?mdecho-frame=1`}
      source={data.source}
      filePath={data.filePath}
      relPath={data.relPath}
      entries={data.entries}
      settings={data.settings}
      changedLines={data.changedLines ?? []}
      change={data.change}
      cliReadMode={data.readMode ?? false}
    />
  ) : (
    <App
      bodyHtml={data.bodyHtml}
      source={data.source}
      sourceHash={data.sourceHash}
      filePath={data.filePath}
      relPath={data.relPath}
      entries={data.entries}
      settings={data.settings}
      changedLines={data.changedLines ?? []}
      deletions={data.deletions ?? []}
      change={data.change}
      cliReadMode={data.readMode ?? false}
    />
  ),
);
