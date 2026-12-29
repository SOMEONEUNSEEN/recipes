import assert from "node:assert/strict";
import { test } from "node:test";
import { recipePresetQuery } from "../src/lib/recipe-render.js";
import { pageQuery, publishedVersions, versionDifferences, versionLink } from "../src/lib/version-selection.js";

const gateway = "https://recipes.example.org";
const version = "v0.34.0";
const location = "https://r1.example.org/org/model?hardware=old&foo=x&foo=y#presets";

test("strict preset links include the hardware floor without changing legacy links", () => {
  const recipe = {
    strategy_min_gpus: { gb200: 32 },
    presets: { tuned: { hardware: "gb200", strategy: "multi_node_tp_pp" } },
  };
  const nodes = (profiles) => new URLSearchParams(recipePresetQuery(recipe, "tuned", profiles)).get("nodes");
  assert.equal(nodes(null), "2");
  assert.equal(nodes({ gb200: { gpu_count: 8 } }), "4");
});

test("version and permanent links use the current selection, including implicit defaults", () => {
  const query = "hardware=ascend_910c&variant=default&strategy=pd_cluster&preset=p&point=small&prefill_rank=1";
  for (const id of [version, version + "-r1", "latest"]) {
    assert.equal(versionLink(gateway, id, location, query), gateway + "/v/" + id + "/org/model?foo=x&foo=y&" + query + "#presets");
  }
  const baseline = versionLink(gateway, version, location, "strategy=single_node_tp");
  assert.equal(new URL(baseline).searchParams.get("preset"), "baseline");
  // No builder on missing/incompatible pages. Preserve the original request.
  assert.equal(versionLink("", version, location), location.replace("/org/", "/v/v0.34.0/org/"));
});

test("history is newest first, but a rollback keeps the channel on its approved revision", () => {
  const r1 = version + "-r1", r10 = version + "-r10";
  const data = {
    schema_version: 1,
    channels: {
      [version]: { current: r1, state: "fixes-only" },
      "v0.35.0": { current: "v0.35.0-r1", state: "active" },
    },
    revisions: {
      [r1]: { version, origin: "https://r1.example.org" },
      [r10]: { version, origin: "http://localhost:3310" },
      [version + "-r3"]: { version, origin: "https://user@example.org" },
      "v0.35.0-r1": { version: "v0.35.0", origin: null },
    },
  };
  assert.deepEqual(publishedVersions(data), [{ version, current: r1, state: "fixes-only", history: [r10, r1] }]);
  assert.deepEqual(publishedVersions(null), []);
});

const resolved = {
  selection: {
    hardware: "h200", variant: "default", strategy: "pd_cluster", nodes: 2,
    features: [], modes: { mtp: "fast" }, advanced: [], preset: null, point: null,
    pd: { prefill: { nodes: 1, rank: 0, parallelism: "tp" } },
  },
  rendering: { command: "must not leak", pd_connector: "nixl" },
};
const differences = (query, result = resolved) => versionDifferences(new URLSearchParams(query), result);

test("a compatible baseline and a named preset with its point resolve cleanly", () => {
  assert.deepEqual(differences("hardware=h200&variant=default&strategy=pd_cluster&preset=baseline&features=none&fmode=mtp:fast&prefill_rank=0&pd_connector=nixl"), []);
  const selection = { ...resolved.selection, preset: "tuned", point: "small" };
  assert.deepEqual(differences("preset=tuned&point=small", { ...resolved, selection }), []);
});

test("report dropped presets, points, modes and topology alongside renderer adjustments", () => {
  const adjusted = [{ param: "hardware", requested: "unknown", used: "h200", reason: "unsupported" }];
  const query = "hardware=unknown&variant=int4&strategy=single_node_tp&preset=missing&point=other&prefill_rank=4&fmode=mtp:missing";
  const issues = differences(query, { ...resolved, selection: { ...resolved.selection, adjusted } });
  assert.deepEqual(issues[0], adjusted[0]);
  assert.deepEqual(issues.map((issue) => issue.param).sort(), [...new URLSearchParams(query).keys()].sort());
  assert.equal(JSON.stringify(issues).includes("must not leak"), false);
});

test("preserve duplicate page parameters and reject ambiguous selections", () => {
  const query = pageQuery({ hardware: ["h200", "h100"], extra: "1" });
  assert.deepEqual(versionDifferences(query, resolved)[0].requested, ["h200", "h100"]);
});

test("Omni adjustments and a missing rendering cannot silently pass", () => {
  const omni = { ...resolved, selection: { hardware: "h200", variant: "default", task: "t2i" } };
  assert.deepEqual(differences("hardware=h200&task=t2i", omni), []);
  assert.equal(differences("task=t2v", omni)[0].param, "task");
  assert.equal(differences("", { ...resolved, rendering: null })[0].param, "command");
});

test("a rejected hardware and checkpoint pair keeps the renderer's explanation", () => {
  const query = "hardware=ascend_910c&variant=int4";
  const error = { code: "unsupported_variant", message: "Unsupported INT4 checkpoint on 910C." };
  const selection = { hardware: "ascend_910c", variant: "int4", adjusted: [] };
  assert.deepEqual(differences(query, { selection, error, rendering: null }), [
    { param: "command", reason: error.message },
  ]);
});
