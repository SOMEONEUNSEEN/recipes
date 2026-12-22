// Only the Recipes controller checkout supplies maintenance policy, locks and
// renderer commits. A source PR supplies its base branch and recipe data.
import fs from "node:fs";
import path from "node:path";
import { loadRevision, policyFor } from "./release-policy.mjs";
import { hash, REVISION } from "./releases.mjs";

// A caller without a PR (e.g. a manual validation) may name the channel.
// For a PR, an explicit version may confirm but never override the base ref.
export function resolveReleaseTarget({ root, source, baseRef, version, repository }) {
  if (baseRef === "main") {
    // A different repository's main may be a registered maintenance source.
    // Only an exact repository match may shadow the default main route.
    if (root && repository && fs.existsSync(path.join(root, "versions", "catalog.json"))) {
      const mapped = releaseTargets({ root, source, baseRef, version, repository });
      if (mapped.length > 1) throw new Error(`Ambiguous main branch in ${repository}`);
      if (mapped.length === 1) {
        if (version && version !== mapped[0].manifest.version) throw new Error(`main does not target ${version}`);
        return mapped[0];
      }
    }
    if (version && version !== "latest") throw new Error(`main does not target ${version}`);
    return null;
  }
  if (!baseRef && !version) throw new Error("Missing recipe target");
  const matches = releaseTargets({ root, source, baseRef, version, repository });
  if (matches.length !== 1) {
    throw new Error(`${repository || source}@${baseRef || version} matches ${matches.length} maintenance channels, expected exactly one`);
  }
  const [target] = matches;
  if (version && version !== target.manifest.version) {
    throw new Error(`${source}@${baseRef} targets ${target.manifest.version}, not ${version}`);
  }
  return target;
}

export function trackedRepositories(root, source) {
  return new Set(releaseTargets({ root, source }).map(target => target.repository));
}

function releaseTargets({ root, source, baseRef, version, repository }) {
  const versions = path.resolve(root, "versions");
  const catalog = JSON.parse(fs.readFileSync(path.join(versions, "catalog.json"), "utf8"));
  const matches = [];
  for (const [runtime, channel] of Object.entries(catalog.channels)) {
    if (channel.state === "archived" || (!baseRef && version && runtime !== version)) continue;
    const policy = policyFor(runtime, channel, root);
    const input = policy.sources?.[source];
    if (!input?.ref || (baseRef && input.ref !== baseRef)) continue;
    if ((baseRef || !version) && input.mode !== "track") continue;
    const id = channel.current;
    const approved = catalog.revisions?.[id];
    if (REVISION.exec(id)?.[1] !== runtime || approved?.version !== runtime) {
      throw new Error(`Invalid current revision of ${runtime}`);
    }
    const release = loadRevision(catalog, id, root);
    const spec = release.config.channels[id][source];
    if (!spec?.repo) throw new Error(`${id} does not include ${source}`);
    // A reviewed maintenance branch can live in a fork of the original source.
    const repo = input.repo ?? spec.repo;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split("/")[1] !== spec.repo.split("/")[1]) {
      throw new Error(`Invalid repository for ${source}`);
    }
    if (repository && repo !== repository) continue;
    matches.push({ ...release, repository: repo, baseRef: input.ref });
  }
  return matches;
}

// A release preview can become stale even when the candidate tree is unchanged.
// inputs_sha256 covers the complete source config and the approved lock.
export function previewMarker({ repo, pr, sha, treeSha, release }) {
  const marker = { repo, pr, sha, tree_sha: treeSha };
  if (!release) return marker;
  const { id, version, renderer, inputs_sha256 } = release.manifest;
  const manifest_sha256 = hash(JSON.stringify(release.manifest));
  const inputs = { ...marker, base_ref: release.baseRef, channel: version, revision: id, renderer, inputs_sha256, manifest_sha256 };
  return { ...inputs, identity: hash(JSON.stringify(inputs)) };
}
