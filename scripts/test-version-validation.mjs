import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { previewMarker, resolveReleaseTarget, trackedRepositories } from "./lib/release-inputs.mjs";
import { hash, inputsHash } from "./lib/releases.mjs";

const version = "v0.34.0";
const id = version + "-r1";
const source = "vllm-ascend";
const repo = "vllm-project/vllm-ascend";
const baseRef = "releases/" + version;
const pr = { repo, pr: 15, sha: "e".repeat(40), treeSha: "f".repeat(40) };

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "recipes-target-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, data) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), JSON.stringify(data));
  };
  const specs = {
    vllm: { repo: "vllm-project/vllm", role: "core", path: "recipes", ref: version },
    [source]: { repo, role: "overlay", path: "recipes", ref: version + "rc1", scope: { brands: ["Huawei"] } },
  };
  const config = { frozen: true, default_channel: id, channels: { [id]: specs } };
  const lock = { [id]: Object.fromEntries(Object.entries(specs).map(([name, spec]) => [
    name, { repo: spec.repo, path: spec.path, ref: spec.ref, sha: "a".repeat(40), tree_sha: "b".repeat(40) },
  ])) };
  const manifest = {
    id, version, renderer: "c".repeat(40), runtime_sha: "d".repeat(40), generation: 1,
    coverage: "partial", excluded: [], inputs_sha256: inputsHash(config, lock),
  };
  const catalog = {
    channels: { [version]: { current: id, state: "active", generation: 1 } },
    revisions: { [id]: { version, origin: null, digest: hash(JSON.stringify(manifest)) } },
  };
  const policy = {
    runtime: version, state: "active",
    sources: { vllm: { mode: "pinned", ref: version }, [source]: { mode: "track", ref: baseRef } },
  };
  write("sources.yaml", { default_channel: "latest", channels: { latest: { [source]: { ...specs[source], ref: "main" } } } });
  write("versions/catalog.json", catalog);
  write(`versions/${version}/maintenance.yaml`, policy);
  write(`versions/${id}/manifest.json`, manifest);
  write(`versions/${id}/sources.yaml`, config);
  write(`versions/${id}/sources.lock.json`, lock);
  const resolve = opts => resolveReleaseTarget({ root, source, baseRef, ...opts });
  return { root, write, resolve, policy, catalog, lock, manifest };
}

test("main works without a catalog and maintenance uses only registered source branches", t => {
  assert.equal(resolveReleaseTarget({ source, baseRef: "main" }), null);
  const { resolve, root, lock } = fixture(t);
  const release = resolve({ repository: repo, version });
  assert.equal(release.dir, path.join(root, "versions", id));
  assert.deepEqual(release.lock, lock);
  assert.equal(release.manifest.id, id);
  assert.equal(resolve({ baseRef: undefined, version }).manifest.id, id);
  assert.throws(() => resolve({ baseRef: "main", version }), /does not target/);
  assert.throws(() => resolve({ baseRef: "releases/unknown" }), /matches 0/);
  assert.throws(() => resolve({ source: "vllm", baseRef: version }), /matches 0/);
  assert.throws(() => resolve({ repository: "other/repo" }), /matches 0/);
  assert.throws(() => resolve({ version: "v0.35.0" }), /targets v0.34.0/);
});

test("a registered fork may maintain the upstream baseline without replacing its pins", t => {
  const { root, resolve, policy, write } = fixture(t);
  const fork = "my-org/vllm-ascend";
  policy.sources[source].repo = fork;
  write(`versions/${version}/maintenance.yaml`, policy);
  assert.deepEqual([...trackedRepositories(root, source)], [fork]);
  const target = resolve({ repository: fork });
  assert.equal(target.repository, fork);
  assert.equal(target.lock[id][source].repo, repo);
  assert.throws(() => resolve({ repository: repo }), /matches 0/);
});

test("a registered fork main is distinct from the upstream main", t => {
  const { resolve, policy, write } = fixture(t);
  const fork = "other/vllm-ascend";
  policy.sources[source] = { mode: "track", repo: fork, ref: "main" };
  write(`versions/${version}/maintenance.yaml`, policy);
  assert.equal(resolve({ baseRef: "main", repository: fork }).manifest.version, version);
  assert.equal(resolve({ baseRef: "main", repository: repo }), null);
  assert.throws(() => resolve({ baseRef: "main", repository: fork, version: "v0.35.0" }), /does not target/);
});

test("explicit version cannot override ambiguous, archived or mismatched policy", t => {
  const { write, resolve, catalog, policy } = fixture(t);
  const other = "v0.35.0";
  const otherId = other + "-r1";
  const release = resolve();
  const config = { frozen: true, default_channel: otherId, channels: { [otherId]: release.config.channels[id] } };
  const lock = { [otherId]: release.lock[id] };
  const manifest = { ...release.manifest, version: other, id: otherId, inputs_sha256: inputsHash(config, lock) };
  catalog.channels[other] = { state: "active", current: otherId };
  catalog.revisions[otherId] = { version: other, digest: hash(JSON.stringify(manifest)) };
  write("versions/catalog.json", catalog);
  write(`versions/${other}/maintenance.yaml`, { ...policy, runtime: other });
  write(`versions/${otherId}/manifest.json`, manifest);
  write(`versions/${otherId}/sources.yaml`, config);
  write(`versions/${otherId}/sources.lock.json`, lock);
  assert.throws(() => resolve({ version }), /matches 2/);
  catalog.channels[other].state = "archived";
  catalog.channels[version].state = "fixes-only";
  write("versions/catalog.json", catalog);
  assert.throws(() => resolve(), /Inconsistent channel policy/);
  write(`versions/${version}/maintenance.yaml`, { ...policy, state: "fixes-only" });
  assert.equal(resolve().manifest.id, id);
  catalog.channels[version].state = "archived";
  write("versions/catalog.json", catalog);
  assert.throws(() => resolve(), /matches 0/);
});

test("the approved digest pins both the renderer and source lock", t => {
  const { write, resolve, lock, manifest } = fixture(t);
  write(`versions/${id}/manifest.json`, { ...manifest, renderer: "main" });
  assert.throws(() => resolve(), /Invalid release manifest/);
  write(`versions/${id}/manifest.json`, { ...manifest, renderer: "1".repeat(40) });
  assert.throws(() => resolve(), /revision has changed/);
  write(`versions/${id}/manifest.json`, manifest);
  lock[id].vllm.sha = "2".repeat(40);
  write(`versions/${id}/sources.lock.json`, lock);
  assert.throws(() => resolve(), /inputs do not match/);
});

test("release preview identity changes on PR, renderer, source lock and manifest updates", t => {
  const release = fixture(t).resolve();
  const marker = previewMarker({ ...pr, release });
  assert.equal(marker.revision, id);
  assert.equal(marker.channel, version);
  assert.equal(previewMarker(pr).identity, undefined);
  assert.notEqual(previewMarker({ ...pr, release, sha: "1".repeat(40) }).identity, marker.identity);
  for (const change of [{ renderer: "1".repeat(40) }, { inputs_sha256: "2".repeat(64) }, { generation: 3 }]) {
    const changed = { manifest: { ...release.manifest, ...change } };
    assert.notEqual(previewMarker({ ...pr, release: changed }).identity, marker.identity);
  }
});

test("preview dry run checks the PR base, branch marker and fork registration", t => {
  const { root, resolve, write, policy } = fixture(t);
  const script = fileURLToPath(new URL("./preview-prs.mjs", import.meta.url));
  const gitDir = execFileSync("git", ["rev-parse", "--absolute-git-dir"], { encoding: "utf8" }).trim();
  const preview = (ref, marker = null, repository = repo) => {
    const mock = `
      globalThis.fetch = async url => {
        if (url.includes("/git/matching-refs/")) {
          return Response.json(${!!marker} ? [{ ref: "refs/heads/preview/${source}-pr-15" }] : []);
        }
        if (url.includes("/contents/public/preview.json")) return Response.json(${JSON.stringify(marker)});
        if (url.endsWith("/pulls/15")) return Response.json({
          state: "open", base: {ref: ${JSON.stringify(ref)}}, head: {sha: "${pr.sha}", ref: "main"}
        });
        if (url.includes("/contents/")) return Response.json([{name: "recipes", type: "dir", sha: "${pr.treeSha}"}]);
        throw new Error("Unexpected URL " + url);
      };`;
    return spawnSync(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(mock),
      script, "--source", source, "--pr", String(pr.pr), "--repo", repository, "--dry-run"], {
      cwd: root, encoding: "utf8", env: { ...process.env, RECIPES_SOURCES: "", GIT_DIR: gitDir },
    });
  };
  const marker = previewMarker({ ...pr, release: resolve() });
  const mapped = preview(baseRef, { ...marker, sha: "0".repeat(40) });
  assert.equal(mapped.status, 0, mapped.stderr);
  assert.ok(mapped.stdout.includes(id));
  assert.match(preview(baseRef, marker).stdout, /inputs unchanged/);
  assert.match(preview("main", marker).stdout, /latest/);
  const unmapped = preview("releases/unknown");
  assert.notEqual(unmapped.status, 0);
  assert.match(unmapped.stderr, /matches 0/);
  const fork = "my-org/vllm-ascend";
  assert.match(preview(baseRef, null, fork).stderr, /Unregistered maintenance repository/);
  policy.sources[source].repo = fork;
  write(`versions/${version}/maintenance.yaml`, policy);
  assert.ok(preview(baseRef, null, fork).stdout.includes(id));
  assert.match(preview("main", null, fork).stderr, /cannot replace the default channel/);
});
