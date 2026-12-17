import path from "node:path";
import { gh } from "./github.mjs";

export function normalizedPath(p) {
  const n = path.posix.normalize(p || ".").replace(/\/$/, "");
  return n === "." ? "" : n;
}

// → { sha, tree_sha } for `ref`, where tree_sha identifies the recipe dir.
export async function resolveRef(repo, ref, subPath) {
  const commit = await gh(`/repos/${repo}/commits/${encodeURIComponent(ref)}`);
  const sha = commit.sha;
  const sub = normalizedPath(subPath);
  if (!sub) return { sha, tree_sha: commit.commit.tree.sha };
  const parent = path.posix.dirname(sub);
  const listing = await gh(
    `/repos/${repo}/contents/${parent === "." ? "" : parent}?ref=${sha}`
  );
  const entry = Array.isArray(listing)
    ? listing.find((e) => e.name === path.posix.basename(sub) && e.type === "dir")
    : null;
  if (!entry) throw new Error(`${repo}@${sha.slice(0, 12)} has no directory ${sub}/`);
  return { sha, tree_sha: entry.sha };
}
