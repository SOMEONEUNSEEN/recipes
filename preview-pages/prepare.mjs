import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { getAllRecipes } from "../src/lib/recipes.js";
import { previewMarkdown } from "./export-links.mjs";
import { resolveSelection } from "../src/lib/recipe-render.js";
import { selectionMarkdown } from "../src/lib/recipe-markdown.js";
import { loadTaxonomy } from "../src/lib/taxonomy.js";
import { loadStrategies } from "../src/lib/strategies.js";

const repo = "https://github.com/SOMEONEUNSEEN";
const site = "https://someoneunseen.github.io";
const prefix = "/recipes";
const out = "preview-pages/public";
const data = "preview-pages/generated";
function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content, null, 2) + "\n");
}
const lock = JSON.parse(fs.readFileSync("sources.lock.json", "utf8")).latest["vllm-ascend"];
const renderer = JSON.parse(fs.readFileSync("preview-pages/renderer.json", "utf8")).commit;
execFileSync("git", ["merge-base", "--is-ancestor", renderer, "HEAD"]);
execFileSync("git", ["diff", "--exit-code", renderer, "HEAD", "--", "src", "scripts", "hooks", "strategies", "kv_store", "taxonomy.yaml", "models", "package.json", "pnpm-lock.yaml"]);
const provenance = { renderer: repo + "/recipes/commit/" + renderer, source: repo + "/vllm-ascend/tree/" + lock.sha + "/recipes" };
const taxonomy = loadTaxonomy();
const strategies = loadStrategies();
fs.cpSync("public/platform-logos", out + "/platform-logos", { recursive: true });
const examples = [], models = {};
for (const recipe of getAllRecipes()) {
  for (const [key, preset] of Object.entries(recipe.presets || {})) {
    if (!preset.pd_launch && !preset.single_engine_pool) continue;
    const id = recipe.hf_id;
    if (!recipe.source?.overlays?.some((layer) => layer.repo === lock.repo && layer.sha === lock.sha))
      throw new Error("Missing pinned Ascend overlay for " + id);
    if (!models[id]) {
      models[id] = recipe;
      fs.mkdirSync(path.dirname(out + "/" + id), { recursive: true });
      fs.cpSync("public/" + id + "/presets", out + "/" + id + "/presets", { recursive: true });
    }
    const points = Object.keys(preset.points || {});
    for (const point of points.length ? points : [null]) {
      const query = new URLSearchParams({ hardware: preset.hardware, variant: preset.variants[0], strategy: preset.strategy, preset: key, kv_offload: preset.select.kv_offload });
      if (point) query.set("point", point);
      const result = resolveSelection(recipe, query, strategies, taxonomy);
      if (result.selection.preset !== key || !(result.rendering?.pd_launch || result.rendering?.single_engine_pool))
        throw new Error("Incomplete preview for " + id + " / " + key);
      const file = "/exports/" + id + "/" + key + (point ? "-" + point : "");
      const page = prefix + "/" + id + "/?" + query;
      const urls = { page: site + page, json: site + prefix + file + ".json", md: site + prefix + file + ".md" };
      write(out + file + ".json", { hf_id: id, ...result.rendering, selection: result.selection, page_url: urls.page, markdown_url: urls.md });
      write(out + file + ".md", previewMarkdown(selectionMarkdown(recipe, result, { taxonomy, strategies, urls }), site, id));
      examples.push({ model: id, label: preset.label + (point ? " · " + preset.points[point].label : ""), path: file, page, json: prefix + file + ".json", md: prefix + file + ".md" });
    }
  }
}
if (!examples.length) throw new Error("No pool presets in the selected sources");
for (const [name, value] of Object.entries({ models, examples, provenance, taxonomy, strategies })) write(data + "/" + name + ".json", value);
write(out + "/preview.json", { ...provenance, examples });
