/**
 * Keep one preview branch per open source-repo pull request that changes
 * recipes, so Vercel deploys each one as a branch preview.
 *
 *   node scripts/preview-prs.mjs --source vllm [--label recipe] [--max 20] [--dry-run]
 *   node scripts/preview-prs.mjs --source vllm --pr 63244 [--dry-run]   # just these PRs
 *   node scripts/preview-prs.mjs --source vllm --repo myorg/vllm --pr 1 --dry-run
 *
 * A preview branch `preview/<source>-pr-<N>` starts at the trusted renderer for
 * the PR base (this HEAD on main, a pinned SHA on a maintenance branch).
 * Its lock pins the source to the PR head, with the base from trusted policy,
 * and `public/preview.json` records the candidate inputs. With `--pr`
 * (what the source repo dispatches on each PR event) only those PRs are handled,
 * and a closed PR's branch is deleted. Without it, every open PR carrying
 * `--label` gets a branch, and branches of closed or unlabeled PRs are deleted.
 * Release previews also track changes to the PR head, renderer and manifest.
 * The source repo links the preview from its PR:
 *   https://vllm-recipes-git-preview-<source>-pr-<N>-inferact-inc.vercel.app
 *
 * Only the PR's commit and tree ids are handled here; nothing from the PR is
 * run. Needs GITHUB_TOKEN and a checkout that can push to this repository.
 */

import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import yaml from "js-yaml";
import { ROOT, loadLock, loadSources, parseArgs } from "./lib/content-sources.mjs";
import { previewMarker, resolveReleaseTarget, trackedRepositories } from "./lib/release-inputs.mjs";
import { validateReleaseBuild } from "./lib/build-release.mjs";

const args = parseArgs(process.argv.slice(2));
const source = args.source;
if (!source) {
  console.error("usage: preview-prs.mjs --source <name> [--repo <owner/name>] [--label <label>] [--max <n>] [--pr <n,n>] [--dry-run]");
  process.exit(2);
}
const label = args.label || "recipe";
const max = Number(args.max || 20);
const dryRun = Boolean(args["dry-run"]);
const selfRepo = process.env.GITHUB_REPOSITORY || "vllm-project/recipes";
const MARKER = "public/preview.json";

const { defaultChannel, channels } = loadSources();
const spec = channels[defaultChannel]?.[source];
if (!spec?.repo || spec.local) throw new Error(`sources.yaml: ${defaultChannel}.${source} is not a remote source`);
const repo = args.repo || spec.repo;
const maintenanceOnly = repo !== spec.repo;
if (maintenanceOnly && !trackedRepositories(ROOT, source).has(repo)) {
  throw new Error(`Unregistered maintenance repository for ${source}: ${repo}`);
}
// Fork PR numbers and upstream PR numbers are independent.
const prefix = maintenanceOnly ? `preview/${source}/${repo}/pr-` : `preview/${source}-pr-`;

async function gh(apiPath, { method = "GET", raw = false, allow404 = false } = {}) {
  const headers = {
    Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
    "User-Agent": "vllm-recipes-preview",
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com${apiPath}`, { method, headers });
  if (allow404 && res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub API ${method} ${apiPath}: ${res.status} ${await res.text()}`);
  return raw ? res.text() : res.json();
}

function git(...argv) {
  return execFileSync("git", argv, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
}

async function labeledPrs() {
  const numbers = [];
  const q = encodeURIComponent(`repo:${repo} is:pr is:open label:"${label}"`);
  for (let page = 1; ; page++) {
    const res = await gh(`/search/issues?q=${q}&per_page=100&page=${page}`);
    numbers.push(...res.items.map((item) => item.number));
    if (res.items.length < 100) return numbers;
  }
}

async function recipeTree(sha, subPath) {
  if (subPath === ".") return (await gh(`/repos/${repo}/git/commits/${sha}`)).tree.sha;
  const parent = path.posix.dirname(subPath);
  const entries = await gh(`/repos/${repo}/contents/${parent === "." ? "" : parent}?ref=${sha}`);
  return entries.find((e) => e.name === path.posix.basename(subPath) && e.type === "dir")?.sha || null;
}

async function previewMatches(branch, candidate) {
  const data = await gh(`/repos/${selfRepo}/contents/${MARKER}?ref=${encodeURIComponent(branch)}`,
    { raw: true, allow404: true });
  if (!data) return false;
  const marker = JSON.parse(data);
  if (candidate.identity) return Object.entries(candidate).every(([key, value]) => marker[key] === value);
  return !marker.identity && marker.tree_sha === candidate.tree_sha;
}

const base = git("rev-parse", "HEAD");

async function pushPreview(marker, release) {
  const { pr, sha, tree_sha } = marker;
  const branch = `${prefix}${pr}`;
  const renderer = release?.manifest.renderer ?? base;
  const channel = release?.manifest.id ?? defaultChannel;
  const lock = release ? structuredClone(release.lock) : loadLock();
  const entry = lock[channel]?.[source];
  if (!entry) throw new Error(`sources.lock.json has no ${channel}.${source} entry`);
  lock[channel][source] = { ...entry, sha, tree_sha, resolved_at: new Date().toISOString() };
  // Actions uses a shallow checkout. Never fetch a renderer from the PR.
  if (renderer !== base) {
    try {
      git("rev-parse", "--verify", "--quiet", `${renderer}^{commit}`);
    } catch {
      git("fetch", "-q", "--no-tags", "--depth=1", "origin", renderer);
    }
  }
  // Leave the controller and every published lock untouched between PRs.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "recipes-preview-"));
  const preview = (...argv) => git("-C", tmp, ...argv);
  git("worktree", "add", "-q", "--detach", tmp, renderer);
  try {
    if (release) {
      const config = structuredClone(release.config);
      const target = { repo, ref: release.baseRef };
      Object.assign(config.channels[channel][source], target);
      Object.assign(lock[channel][source], target);
      fs.writeFileSync(path.join(tmp, "sources.yaml"), yaml.dump(config));
    }
    fs.writeFileSync(path.join(tmp, "sources.lock.json"), JSON.stringify(lock, null, 2) + "\n");
    if (release) {
      validateReleaseBuild(tmp, release.manifest);
      const current = await gh(`/repos/${repo}/pulls/${pr}`);
      if (current.state !== "open" || current.head.sha !== sha || current.base.ref !== release.baseRef) {
        throw new Error("PR changed during validation, discarding the stale preview");
      }
      // Keep the controller's workflows even for older renderer commits.
      preview("restore", "--source", base, "--staged", "--worktree", "--", ".github/workflows");
    }
    fs.writeFileSync(path.join(tmp, MARKER), JSON.stringify(marker, null, 2) + "\n");
    preview("add", "sources.yaml", "sources.lock.json", MARKER);
    preview("commit", "-q", "-s", "-m", `Preview ${repo}#${pr} at ${sha.slice(0, 12)}`);
    git("push", "-q", "--force", "origin", `${preview("rev-parse", "HEAD")}:refs/heads/${branch}`);
  } finally {
    git("worktree", "remove", "--force", tmp);
  }
}

const existing = new Set(
  (await gh(`/repos/${selfRepo}/git/matching-refs/heads/${prefix}`))
    .map((ref) => Number(ref.ref.slice(`refs/heads/${prefix}`.length))),
);
// A dispatch names one PR; cap a list so one request can't fan out widely.
const MAX_PRS = 10;
const prArgs = args.pr ? String(args.pr).split(",") : null;
const only = prArgs ? [...new Set(prArgs.map(Number))] : null;
if (prArgs && (only.length > MAX_PRS || !prArgs.every((n) => /^\d{1,7}$/.test(n)))) {
  throw new Error(`--pr takes up to ${MAX_PRS} PR numbers, got "${args.pr}"`);
}
const wanted = only || await labeledPrs();
const keep = new Set(wanted);
let rebuilt = 0;

for (const pr of wanted) {
  const pull = await gh(`/repos/${repo}/pulls/${pr}`);
  if (pull.state !== "open") {
    keep.delete(pr);
    if (!existing.has(pr)) {
      console.log(`  - #${pr}: closed, no preview`);
      continue;
    }
    console.log(`  ✗ #${pr}: closed, deleting ${prefix}${pr}`);
    if (!dryRun) git("push", "-q", "origin", "--delete", `refs/heads/${prefix}${pr}`);
    continue;
  }
  let release;
  try {
    release = resolveReleaseTarget({ root: ROOT, source, baseRef: pull.base.ref, repository: repo });
    if (maintenanceOnly && !release) throw new Error(`${repo} cannot replace the default channel`);
    // Branch deployments have no per-branch RECIPES_HIDDEN setting.
    if (release?.manifest.excluded.length) throw new Error("Cannot preview a revision with hidden recipes");
  } catch (error) {
    console.error(`  ✗ #${pr}: ${error.message}`);
    process.exitCode = 1;
    continue;
  }
  const target = release ? release.config.channels[release.manifest.id][source] : spec;
  const subPath = path.posix.normalize(target.path || ".").replace(/\/$/, "");
  const sha = pull.head.sha;
  const treeSha = await recipeTree(sha, subPath);
  if (!treeSha) {
    console.log(`  - #${pr}: no ${subPath}/ at ${sha.slice(0, 12)}`);
    keep.delete(pr);
    continue;
  }
  const marker = previewMarker({ repo, pr, sha, treeSha, release });
  if (existing.has(pr) && await previewMatches(`${prefix}${pr}`, marker)) {
    console.log(`  ✓ #${pr}: preview inputs unchanged`);
    continue;
  }
  if (rebuilt >= max) {
    console.log(`  … #${pr}: over --max ${max}, next run`);
    continue;
  }
  console.log(`  ↑ #${pr} → ${sha.slice(0, 12)} (${subPath}/ ${treeSha.slice(0, 12)}, ${marker.revision || defaultChannel})`);
  if (!dryRun) {
    try {
      await pushPreview(marker, release);
    } catch (error) {
      console.error(`  ✗ #${pr}: ${error.message}`);
      process.exitCode = 1;
    }
  }
  rebuilt++;
}

if (!only) {
  for (const pr of existing) {
    if (keep.has(pr)) continue;
    console.log(`  ✗ #${pr}: closed or unlabeled, deleting ${prefix}${pr}`);
    if (!dryRun) git("push", "-q", "origin", "--delete", `refs/heads/${prefix}${pr}`);
  }
}
