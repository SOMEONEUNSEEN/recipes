// Run from an inspected renderer checkout. Import its own resolver, never execute
// generated commands. The assembly is explicit to prevent repo-root fallback.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
  options: { markdown: { type: "boolean" }, summary: { type: "boolean" } },
  allowPositionals: true,
});
const [content, id, ...queries] = positionals;
if ((values.summary && values.markdown) || !content || !/^[^/?#\s]+\/[^/?#\s]+$/.test(id ?? "")) {
  throw new Error("Usage: node probe-selection.mjs [--summary|--markdown] <assembled-dir> <org/model> [query ...]");
}
const root = resolve(content);
const provenance = JSON.parse(readFileSync(resolve(root, "provenance.json"), "utf8"));
process.env.RECIPES_CONTENT_DIR = root;
const load = (name) => import(pathToFileURL(resolve("src/lib", name + ".js")).href);
const { contentDir } = await load("content-root");
if (resolve(contentDir()) !== root) throw new Error("Renderer did not select the supplied assembly");
const { getRecipeByHfId, findVariantRedirect } = await load("recipes");
const parts = id.split("/");
const direct = getRecipeByHfId(...parts);
const redirect = direct ? null : findVariantRedirect(...parts);
const recipe = direct ?? redirect?.parent;
if (!recipe) throw new Error("No assembled recipe or variant redirect for " + id);
const source = provenance.recipes?.[recipe.hf_id];
if (!source || !recipe.source) throw new Error("No assembly provenance for " + recipe.hf_id);

const { resolveSelection, SELECTION_PARAMS } = await load("recipe-render");
const strategies = (await load("strategies")).loadStrategies();
const taxonomy = (await load("taxonomy")).loadTaxonomy();
const md = values.markdown ? await load("recipe-markdown") : null;
const cases = [];
for (const input of queries.length ? queries : [""]) {
  const entry = { input };
  cases.push(entry);
  try {
    if (input.includes("#") || input.includes("://")) throw new Error("Pass only the query string");
    const query = new URLSearchParams(input);
    if (redirect && !query.get("variant")) query.set("variant", redirect.variantKey);
    entry.unrecognized = [...new Set(query.keys())].filter((k) => !SELECTION_PARAMS.includes(k));
    const resolved = resolveSelection(recipe, query, strategies, taxonomy);
    const { selection, options, rendering } = resolved;
    entry.selection = selection;
    if (!values.summary) Object.assign(entry, { options, rendering });
    if (!rendering) throw new Error("No rendering for this selection");
    if (values.summary) {
      const { deploy_type, docker_image, checkpoint_url, hub, pd_connector } = rendering;
      entry.summary = { deploy_type, docker_image, checkpoint_url, hub, pd_connector };
      for (const role of ["prefill", "decode"]) {
        if (!rendering[role]) continue;
        const { nodes, parallelism, tp, pp, pcp, dpLocal, dpSize } = rendering[role];
        entry.summary[role] = { nodes, parallelism, tp, pp, pcp, dpLocal, dpSize };
      }
    }
    if (md) {
      const urls = md.selectionUrls("https://offline.invalid", recipe.hf_id, query, selection.hardware);
      entry.markdown = md.selectionMarkdown(recipe, resolved, { strategies, taxonomy, urls });
    }
  } catch (error) {
    entry.error = error.message;
    process.exitCode = 1;
  }
}
console.log(JSON.stringify({
  channel: provenance.channel, requested: id, parent: recipe.hf_id,
  redirect: redirect?.variantKey ?? null, source, cases,
}, null, 2));
