import { SELECTION_PARAMS } from "./selection-params.js";

export const release = JSON.parse(process.env.RECIPES_RELEASE || "null");

// The address bar omits defaults. Carry the builder's resolved choices across
// deployments, but leave unrelated parameters and section anchors intact.
export function versionLink(catalog, id, location, selection) {
  const url = new URL(location);
  if (selection) {
    const query = new URLSearchParams(selection);
    for (const key of SELECTION_PARAMS) url.searchParams.delete(key);
    for (const [key, value] of query) url.searchParams.set(key, value);
    // No named preset on this revision may mean a new default on the next.
    if (query.has("strategy") && !query.has("preset")) url.searchParams.set("preset", "baseline");
  }
  return `${catalog || url.origin}/v/${id}${url.pathname}${url.search}${url.hash}`;
}

// Only the gateway decides the destination. Never construct a navigation URL
// from an arbitrary deployment origin returned by the catalog.
export function publishedVersions(catalog) {
  if (catalog?.schema_version !== 1) return [];
  const newestFirst = (a, b) => b.localeCompare(a, "en", { numeric: true });
  const revisions = Object.entries(catalog.revisions || {}).filter(([id, entry]) => {
    if (!/^v[\w.-]+-r\d+$/.test(id) || !/^https?:\/\//.test(entry?.origin)) return false;
    try {
      return new URL(entry.origin).origin === entry.origin;
    } catch {
      return false;
    }
  });
  return Object.keys(catalog.channels || {}).sort(newestFirst).flatMap((version) => {
    const { current, state } = catalog.channels[version] || {};
    const history = revisions.filter(([id, entry]) => entry.version === version && id.startsWith(`${version}-r`))
      .map(([id]) => id).sort(newestFirst);
    return history.includes(current) ? [{ version, current, state, history }] : [];
  });
}

// Next passes repeated query keys as arrays on HTML pages. Preserve them, so
// the page and the API can reject ambiguous links in exactly the same way.
export function pageQuery(params) {
  const query = new URLSearchParams();
  for (const [key, values] of Object.entries(params)) {
    for (const value of [values].flat()) query.append(key, value);
  }
  return query;
}

// Versioned readers must opt into any substitutions before seeing commands.
// Some selections (notably Omni and dropped presets) don't report adjustments.
export function versionDifferences(query, { selection, rendering, error }) {
  const differences = new Map((selection.adjusted || []).map((change) => [change.param, change]));
  const values = {
    ...selection,
    preset: selection.preset ?? "baseline",
    features: selection.features?.join(",") || "none",
    advanced: selection.advanced?.join(","),
    kv_offload: selection.kv_offload || "off",
    kv_instances: rendering?.instances,
    pd_connector: rendering?.pd_connector,
  };
  for (const role of ["prefill", "decode"]) {
    const pool = selection.pd?.[role];
    values[`${role}_mode`] = pool?.parallelism;
    for (const key of ["rank", "nodes", "instance"]) values[`${role}_${key}`] = pool?.[key];
  }
  for (const param of SELECTION_PARAMS) {
    if (!query.has(param)) continue;
    const requested = query.get(param);
    let used = values[param] ?? null;
    if (param === "fmode") {
      used = requested.split(",").map((pair) => pair.split(":")[0])
        .filter((key) => Object.hasOwn(selection.modes || {}, key))
        .map((key) => `${key}:${selection.modes[key]}`).join(",");
    }
    if (query.getAll(param).length > 1) {
      differences.set(param, { param, requested: query.getAll(param), used, reason: "specified more than once" });
    } else if (!differences.has(param) && requested && (used == null || String(used) !== requested)) {
      differences.set(param, { param, requested, used, reason: "unavailable for this configuration" });
    }
  }
  if (!rendering && !differences.size) {
    differences.set("command", { param: "command", reason: error?.message || "unable to render this configuration" });
  }
  return [...differences.values()];
}
