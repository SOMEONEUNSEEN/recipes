import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import yaml from "js-yaml";

export const VERSION = /^v\d+\.\d+\.\d+(?:rc\d*)?$/;
export const REVISION = /^(v\d+\.\d+\.\d+(?:rc\d*)?)-r[1-9]\d*$/;
export const SHA = /^[a-f0-9]{40}$/;
export const states = ["active", "fixes-only", "archived"];
export const hash = data => createHash("sha256").update(data).digest("hex");
export const inputsHash = (config, lock) => hash(JSON.stringify([config, lock]));

// Exclude publication metadata (id, resolution time, parent) so a rolled-back
// tree cannot be silently reintroduced by a poll under a fresh revision ID.
export function buildIdentity({ manifest, lock }) {
  const trees = Object.entries(lock[manifest.id]).map(([name, pin]) => [name, pin.tree_sha]).sort();
  return hash(JSON.stringify([manifest.renderer, trees, manifest.excluded]));
}

export function readRelease(dir) {
  const read = file => fs.readFileSync(path.join(dir, file), "utf8");
  const config = yaml.load(read("sources.yaml"));
  const lock = JSON.parse(read("sources.lock.json"));
  const manifest = JSON.parse(read("manifest.json"));
  const { id, version, renderer, generation, coverage, excluded, runtime_sha, inputs_sha256 } = manifest;
  if (!VERSION.test(version) || REVISION.exec(id)?.[1] !== version ||
      !SHA.test(renderer) || (manifest.sourceVersion !== true && !SHA.test(runtime_sha)) ||
      !Number.isSafeInteger(generation) || generation < 0 ||
      !["partial", "full"].includes(coverage) || !Array.isArray(excluded) ||
      !excluded.every(x => typeof x === "string" && /^[\w.-]+\/[\w.-]+$/.test(x)) ||
      (coverage === "full" && excluded.length)) throw new Error("Invalid release manifest");
  if (!config.frozen || config.default_channel !== id || Object.keys(config.channels).join() !== id ||
      Object.keys(lock).join() !== id || inputs_sha256 !== inputsHash(config, lock)) {
    throw new Error(`${id}: frozen inputs do not match the manifest`);
  }
  const specs = config.channels[id];
  if (manifest.sourceVersion === true && (specs.vllm?.ref !== "main" ||
      specs["vllm-ascend"]?.role !== "overlay" || Object.keys(specs).length !== 2 ||
      (specs["vllm-ascend"].commit && specs["vllm-ascend"].commit !== lock[id]["vllm-ascend"]?.sha))) {
    throw new Error(`${id}: invalid Ascend version sources`);
  }
  if (specs.vllm?.role !== "core" || Object.keys(specs).length !== Object.keys(lock[id]).length) {
    throw new Error(`${id}: incomplete sources`);
  }
  for (const [name, spec] of Object.entries(specs)) {
    const pin = lock[id][name];
    if (!pin || spec.local || !spec.ref || !/^[\w.-]+\/[\w.-]+$/.test(spec.repo) ||
        spec.path !== "recipes" || !SHA.test(pin.sha) || !SHA.test(pin.tree_sha) ||
        ["repo", "path", "ref"].some(key => pin[key] !== spec[key])) {
      throw new Error(`${id}: invalid pin for ${name}`);
    }
  }
  return { config, lock, manifest };
}

// Publication generation is independent of the revision number. Rolling back
// to r1 must invalidate a candidate built before r2 was withdrawn.
export function advance(catalog, manifest, { action, generation, origin, digest, identity }) {
  const next = structuredClone(catalog);
  const { version, id, coverage, excluded } = manifest;
  const line = next.channels[version] ?? { generation: 0, state: "active" };
  if (generation !== line.generation) throw new Error("Stale generation");
  const prior = next.revisions[id];
  if (line.state === "archived") throw new Error("Archived channel");
  if (action === "rollback") {
    if (!prior?.origin || prior.version !== version || id === line.current) throw new Error("Unknown rollback target");
    line.hold = line.current;
  } else if (action === "promote") {
    if (prior && (prior.origin || id !== line.current || prior.digest !== digest)) throw new Error("Immutable revision");
    if (!prior && manifest.generation !== generation) throw new Error("Stale candidate");
    if (line.hold && next.revisions[line.hold]?.identity === identity) throw new Error("Withdrawn build");
    if (origin === next.latest || Object.values(next.revisions).some(r => r.origin === origin)) {
      throw new Error("Origin already assigned");
    }
    next.revisions[id] = { version, origin, coverage, excluded, digest, identity };
    delete line.hold;
  } else if (action === "stable") {
    if (line.current !== id || !prior?.origin || prior.coverage !== "full") throw new Error("Ineligible stable revision");
    next.stable = id;
  } else {
    throw new Error("Unknown catalog action");
  }
  if (action !== "stable") {
    if (next.stable === line.current && action === "rollback") next.stable = null;
    line.current = id;
  }
  // Attaching an origin to an already-approved seed does not change its
  // inputs. Candidates built against that seed stay valid.
  if (!(action === "promote" && prior && !prior.origin)) line.generation++;
  next.channels[version] = line;
  return next;
}
