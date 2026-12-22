import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import yaml from "js-yaml";
import { gh } from "./github.mjs";
import { SHA, VERSION, states } from "./releases.mjs";

const ascend = "vllm-ascend";

// Only the controller's root sources file grants roles and scope. A version
// chooses a single Ascend tree. It cannot add a second owner or change core.
export function sourceVersions(root = process.cwd()) {
  const read = file => fs.readFileSync(path.join(root, file), "utf8");
  const latest = yaml.load(read("sources.yaml")).channels?.latest;
  const definitions = latest?.[ascend]?.versions;
  if (definitions === undefined) return {};
  const core = latest.vllm;
  const pin = JSON.parse(read("sources.lock.json")).latest?.vllm;
  if (!core || core.local || core.role !== "core" || core.ref !== "main" ||
      !pin || !SHA.test(pin.sha) || !SHA.test(pin.tree_sha) ||
      ["repo", "ref", "path"].some(key => pin[key] !== core[key])) {
    throw new Error("Source versions require the shared latest.vllm main lock");
  }
  const { versions, ...overlay } = latest[ascend];
  if (overlay.local || overlay.role !== "overlay" || !versions || typeof versions !== "object" || Array.isArray(versions)) {
    throw new Error("Expected a vllm-ascend.versions mapping on the remote overlay");
  }
  const policies = {};
  const tracked = new Set();
  for (const [version, entry] of Object.entries(versions)) {
    const { repo = overlay.repo, ref, commit, state = "active" } = entry ?? {};
    if (!VERSION.test(version) || !states.includes(state) || typeof ref !== "string" ||
        !/^[\w][\w./-]*$/.test(ref) || ref.includes("..") || SHA.test(ref) ||
        !/^[\w.-]+\/vllm-ascend$/.test(repo) || (commit !== undefined && !SHA.test(commit)) ||
        Object.keys(entry).some(key => !["repo", "ref", "commit", "state"].includes(key))) {
      throw new Error(`Invalid Ascend source for ${version}. Use ref and an optional full commit SHA`);
    }
    const key = `${repo.toLowerCase()}@${ref}`;
    if (!commit && state !== "archived") {
      if (tracked.has(key) || (repo.toLowerCase() === overlay.repo.toLowerCase() && ref === overlay.ref)) {
        throw new Error(`Multiple versions track ${key}. Pin a commit for historical versions`);
      }
      tracked.add(key);
    }
    policies[version] = {
      runtime: version, state, sharedCore: pin, grants: { vllm: core, [ascend]: overlay },
      sources: {
        vllm: { mode: "shared", repo: core.repo, ref: core.ref },
        [ascend]: { mode: commit ? "pinned" : "track", repo, ref, commit },
      },
    };
  }
  return policies;
}

// Resolve a pin by SHA, then verify the declared branch actually contains it.
// Once approved, offline builds use the lock even if the branch is deleted.
export async function resolveAscend(input, subPath, resolve, compare = gh) {
  const { repo, ref, commit } = input;
  const pin = await resolve(repo, commit ?? ref, subPath);
  if (commit) {
    const result = await compare(`/repos/${repo}/compare/${commit}...${encodeURIComponent(ref)}?per_page=1`);
    if (pin.sha !== commit || !["ahead", "identical"].includes(result.status)) {
      throw new Error(`${commit} is not on ${repo}@${ref}`);
    }
  }
  return pin;
}

function versionSpecs(policy) {
  const { repo, ref, commit } = policy.sources[ascend];
  return {
    vllm: policy.grants.vllm,
    [ascend]: { ...policy.grants[ascend], repo, ref, ...(commit && { commit }) },
  };
}

export function matchesSource(policy, release) {
  const id = release.manifest.id;
  const pins = release.lock[id];
  const spec = release.config.channels[id];
  const input = policy.sources[ascend];
  return release.manifest.sourceVersion === true &&
    isDeepStrictEqual(spec, versionSpecs(policy)) &&
    ["repo", "ref", "sha", "tree_sha", "path"].every(k => pins.vllm[k] === policy.sharedCore[k]) &&
    (!input.commit || input.commit === pins[ascend].sha);
}

export async function versionInputs(policy, previous, resolve) {
  const specs = versionSpecs(policy);
  const { repo, ref, commit, path } = specs[ascend];
  const id = previous?.manifest.id;
  const old = previous?.lock[id][ascend];
  const sameSource = old?.repo === repo && old.ref === ref && old.path === path &&
    previous.config.channels[id][ascend].commit === commit;
  let pin = old;
  if (!sameSource || !commit || old.sha !== commit) {
    const resolved = await resolveAscend(policy.sources[ascend], path, resolve);
    if (!sameSource || commit || old.tree_sha !== resolved.tree_sha) {
      pin = { repo, ref, path, ...resolved, resolved_at: new Date().toISOString() };
    }
  }
  const pins = { vllm: policy.sharedCore, [ascend]: pin };
  return { specs, pins, changed: !previous || !matchesSource(policy, previous) || pin !== old };
}
