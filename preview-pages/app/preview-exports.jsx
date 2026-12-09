"use client";
import { useSearchParams } from "next/navigation";
import Markdown from "react-markdown";
import { useSelection } from "@/lib/selection-store";
import { resolveSelection } from "@/lib/recipe-render";
import { selectionMarkdown } from "@/lib/recipe-markdown";
import { exportUrls, previewMarkdown } from "../export-links.mjs";

export function PreviewExports({ recipe, taxonomy, strategies, children }) {
  const params = useSearchParams();
  const view = params.get("format");
  const current = useSelection(recipe.hf_id);
  const runbook = recipe.presets?.[current?.preset]?.runbook;
  function render(type) {
    const query = new URLSearchParams(current.query);
    const result = resolveSelection(recipe, query, strategies, taxonomy);
    const urls = exportUrls(window.location.href, query);
    if (type === "json") {
      return JSON.stringify({ hf_id: recipe.hf_id, ...result.rendering, selection: result.selection, page_url: urls.page, markdown_url: urls.md }, null, 2);
    }
    const markdown = current.copyMarkdown?.() ?? selectionMarkdown(recipe, result, { taxonomy, strategies, urls });
    return previewMarkdown(markdown, window.location.origin, recipe.hf_id);
  }
  function download(type) {
    const url = URL.createObjectURL(new Blob([render(type)], { type: type === "md" ? "text/markdown" : "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = recipe.hf_repo + "." + type;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const reading = view === "json" || view === "md";
  return <>
    <div hidden={reading}>
      <div className="mb-4 flex gap-3 text-sm">
        <button className="underline" disabled={!current} onClick={() => download("json")}>Download selection JSON</button>
        <button className="underline" disabled={!current} onClick={() => download("md")}>Download selection Markdown</button>
      </div>
      <section id="recipe-builder">{children}</section>
      {runbook && <section id={"preset-" + current.preset} className="guide-content mt-8">
        <h2>Runbook</h2><Markdown>{runbook}</Markdown>
      </section>}
    </div>
    {reading && current && <pre className="whitespace-pre-wrap break-words text-sm">{render(view)}</pre>}
  </>;
}
