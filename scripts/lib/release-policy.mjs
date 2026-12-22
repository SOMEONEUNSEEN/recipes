import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { hash, inputsHash, readRelease, REVISION, SHA, states, VERSION } from "./releases.mjs";
import { resolveRef } from "./resolve-source.mjs";
import { sourceVersions, versionInputs } from "./source-versions.mjs";

export const json = data => JSON.stringify(data, null, 2) + "\n";

export function policyFor(version, line, root = process.cwd()) {
  if (!VERSION.test(version)) throw new Error("Invalid version");
  const policy = sourceVersions(root)[version] ??
    yaml.load(fs.readFileSync(path.join(root, "versions", version, "maintenance.yaml"), "utf8"));
  if (policy.runtime !== version || !states.includes(policy.state) || (line && line.state !== policy.state)) {
    throw new Error("Inconsistent channel policy");
  }
  return policy;
}

export function loadRevision(catalog, id, root = process.cwd()) {
  if (!REVISION.test(id)) throw new Error("Invalid revision");
  const dir = path.resolve(root, "versions", id);
  const release = readRelease(dir);
  const record = catalog.revisions[id];
  const digest = hash(JSON.stringify(release.manifest));
  if (release.manifest.id !== id || (record && (record.digest !== digest || record.version !== release.manifest.version))) {
    throw new Error(`${id}: revision has changed`);
  }
  return { ...release, dir, digest };
}

export async function candidate({ id, policy, line, previous, grants, renderer, sources, fixes, excluded }, resolve = resolveRef) {
  const version = REVISION.exec(id)?.[1];
  if (!version || version !== policy.runtime || policy.state === "archived" ||
      (policy.state === "fixes-only" && !fixes)) throw new Error("Maintenance not allowed");
  const prior = previous?.manifest;
  renderer ||= prior?.renderer;
  if (!SHA.test(renderer) || (prior && (prior.version !== version || line?.current !== prior.id))) {
    throw new Error("Missing renderer or invalid parent");
  }
  if (policy.sharedCore && sources?.some(name => name !== "vllm-ascend")) {
    throw new Error("Cannot advance shared sources separately. Update latest.vllm on main");
  }
  const mapped = policy.sharedCore && await versionInputs(policy, previous, resolve);
  const specs = mapped?.specs ?? (prior ? structuredClone(previous.config.channels[prior.id]) : {});
  const pins = mapped?.pins ?? (prior ? structuredClone(previous.lock[prior.id]) : {});
  const targets = mapped ? [] : prior ? sources : Object.keys(policy.sources);
  if (!mapped && !targets?.length && renderer === prior?.renderer && !excluded) throw new Error("Select a source to update");
  let changed = !prior || renderer !== prior.renderer || !!excluded || mapped?.changed;
  for (const name of targets || []) {
    const grant = specs[name] ?? grants?.[name];
    const input = policy.sources[name];
    if (!grant || grant.local || !input?.ref || !["track", "pinned"].includes(input.mode) ||
        (pins[name] && input.mode !== "track")) throw new Error(`Cannot advance ${name}`);
    const repo = input.repo || grant.repo;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split("/")[1] !== grant.repo.split("/")[1]) {
      throw new Error(`Invalid source repository for ${name}`);
    }
    const ref = input.ref;
    const resolved = await resolve(repo, ref, grant.path);
    if (pins[name]?.tree_sha === resolved.tree_sha) continue;
    changed = true;
    specs[name] = { ...grant, repo, ref };
    pins[name] = { repo, ref, path: grant.path, ...resolved, resolved_at: new Date().toISOString() };
  }
  if (!changed) return null;
  const config = { schema_version: 1, frozen: true, default_channel: id, channels: { [id]: specs } };
  const lock = { [id]: pins };
  const runtime = mapped ? { sourceVersion: true } :
    { runtime_sha: prior?.runtime_sha || (await resolve(grants.vllm.repo, version, grants.vllm.path)).sha };
  const omitted_sources = Object.keys(grants ?? {}).filter(name => !specs[name]);
  const manifest = {
    id, version, ...runtime, renderer, generation: line?.generation ?? 0,
    coverage: policy.coverage === "full" ? "full" : "partial", omitted_sources,
    excluded: excluded ?? prior?.excluded ?? [], inputs_sha256: inputsHash(config, lock),
    ...(prior && { parent: prior.id }),
  };
  if (manifest.coverage === "full" && omitted_sources.some(name => !grants[name]?.local)) {
    throw new Error("Missing sources for full coverage");
  }
  return { config, lock, manifest };
}

export function storeCandidate({ config, lock, manifest }) {
  const dir = path.join("versions", manifest.id);
  const tmp = fs.mkdtempSync("versions/.candidate-");
  try {
    fs.writeFileSync(path.join(tmp, "manifest.json"), json(manifest));
    fs.writeFileSync(path.join(tmp, "sources.yaml"), yaml.dump(config, { noRefs: true }));
    fs.writeFileSync(path.join(tmp, "sources.lock.json"), json(lock));
    readRelease(tmp);
    if (fs.existsSync(dir)) throw new Error("Revision already exists");
    fs.renameSync(tmp, dir);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// Serialize local writers. In CI the resulting change must additionally land
// by a normal fast-forward against the controller commit that was checked.
export function writeCatalog(file, original, next) {
  const tmp = file + ".lock";
  const fd = fs.openSync(tmp, "wx");
  try {
    if (fs.readFileSync(file, "utf8") !== original) throw new Error("Catalog changed, retry");
    fs.writeFileSync(fd, json(next));
    fs.closeSync(fd);
    fs.renameSync(tmp, file);
  } catch (error) {
    try { fs.closeSync(fd); } catch {}
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}
