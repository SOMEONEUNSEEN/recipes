import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { publishedCatalog, resolveLink, validOrigin } from "../src/lib/version-catalog.js";
import { advance, buildIdentity } from "./lib/releases.mjs";
import { candidate, loadRevision, writeCatalog } from "./lib/release-policy.mjs";

const version = "v0.34.0";
const id = version + "-r1";
const second = version + "-r2";
const initial = JSON.parse(fs.readFileSync("versions/catalog.json"));
const previous = loadRevision(initial, id);
// Legacy releases use independent core and overlay pins.
const policy = { runtime: version, state: "active", sources: {
  "vllm-ascend": { mode: "track", repo: "SOMEONEUNSEEN/vllm-ascend", ref: "codex/recipes/v0.34.0" },
} };
const line = { current: id, state: "active", generation: 1 };
const base = {
  schema_version: 1, latest: null, stable: null,
  channels: { [version]: line, "v0.35.0": { current: "v0.35.0-r1", generation: 3, state: "active" } },
  revisions: { [id]: { version, origin: "https://one.example.org", coverage: "partial" } },
};
const args = { id: second, previous, policy, line, sources: ["vllm-ascend"] };
const update = () => candidate(args, async () => ({ sha: "a".repeat(40), tree_sha: "b".repeat(40) }));

test("an Ascend update inherits the exact core and renderer and does not mutate its parent", async () => {
  const before = JSON.stringify(previous);
  const next = await update();
  assert.equal(next.manifest.renderer, previous.manifest.renderer);
  assert.deepEqual(next.lock[second].vllm, previous.lock[id].vllm);
  assert.equal(next.lock[second]["vllm-ascend"].sha, "a".repeat(40));
  assert.equal(next.manifest.parent, id);
  assert.equal(JSON.stringify(previous), before);
  assert.equal(await candidate(args, async () => previous.lock[id]["vllm-ascend"]), null);
  await assert.rejects(candidate({ ...args, policy: { ...policy, state: "fixes-only" } }), /not allowed/);
  await assert.rejects(candidate({ ...args, policy: { ...policy, state: "archived" } }), /not allowed/);
  await assert.rejects(candidate({ ...args, sources: ["unknown"] }), /Cannot advance/);
});

test("promotion, a competing job, rollback and a withdrawn tree are independent of other versions", async () => {
  const release = await update();
  const opts = { action: "promote", generation: 1, origin: "https://two.example.org", identity: buildIdentity(release) };
  const next = advance(base, release.manifest, opts);
  assert.equal(next.channels[version].current, second);
  assert.equal(next.revisions[id].origin, base.revisions[id].origin);
  assert.deepEqual(next.channels["v0.35.0"], base.channels["v0.35.0"]);
  assert.throws(() => advance(next, release.manifest, opts), /Stale generation/);
  assert.throws(() => advance(next, release.manifest, { action: "stable", generation: 2 }), /Ineligible/);
  const back = advance(next, previous.manifest, { action: "rollback", generation: 2 });
  assert.equal(back.channels[version].generation, 3);
  assert.equal(back.channels[version].current, id);
  assert.equal(back.revisions[second].origin, opts.origin);
  const retry = { ...release.manifest, id: version + "-r3" };
  const newJob = { ...opts, generation: 3, origin: "https://three.example.org" };
  assert.throws(() => advance(back, retry, newJob), /Stale candidate/);
  assert.throws(() => advance(back, { ...retry, generation: 3 }, newJob), /Withdrawn/);
  assert.throws(() => advance(back, release.manifest, newJob), /Immutable/);
  back.channels[version].state = "archived";
  assert.throws(() => advance(back, retry, newJob), /Archived/);
});

test("the gateway preserves deep queries and hides unbound, unknown and unsafe origins", () => {
  const catalog = publishedCatalog(base);
  const root = "https://gateway.example.org/v/";
  const route = "/org/model.md?hardware=a&point=b%2Bc&point=c";
  for (const alias of [version, id]) {
    assert.deepEqual(resolveLink(catalog, root + alias + route), { id, location: "https://one.example.org" + route });
  }
  assert.deepEqual(resolveLink(catalog, root + "latest" + route), { id: "latest", location: route });
  for (const alias of ["stable", "v0.35.0", "v9.9.9", "constructor", version + "//elsewhere"]) {
    assert.equal(resolveLink(catalog, root + alias), null);
  }
  for (const host of ["javascript:alert(1)", "http://remote.example.org", "https://user@example.org", "https://x/y"]) {
    assert.equal(validOrigin(host), false);
  }
  assert.equal(validOrigin("http://127.0.0.1:3000"), true);
  assert.equal(catalog.channels["v0.35.0"], undefined);
});

test("another writer cannot be overwritten while a deployment is being verified", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recipe-catalog-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "catalog.json");
  fs.writeFileSync(file, "old");
  writeCatalog(file, "old", base);
  assert.throws(() => writeCatalog(file, "old", {}), /changed/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), base);
});

test("binding a seed keeps its pending candidate valid and stable is an explicit decision", async () => {
  const seed = structuredClone(base);
  seed.revisions[id].origin = null;
  seed.revisions[id].digest = previous.digest;
  const bound = advance(seed, previous.manifest, {
    action: "promote", generation: 1, origin: "https://seed.example.org", digest: previous.digest,
  });
  assert.equal(bound.channels[version].generation, 1);
  const release = await update();
  const full = { ...release.manifest, coverage: "full" };
  const next = advance(bound, full, { action: "promote", generation: 1, origin: "https://new.example.org" });
  assert.equal(next.stable, null);
  const stable = advance(next, full, { action: "stable", generation: 2 });
  assert.equal(stable.stable, second);
  assert.equal(advance(stable, previous.manifest, { action: "rollback", generation: 3 }).stable, null);
});

test("a newly approved source can join a partial release without replacing other source pins", async () => {
  const name = "vllm-metal";
  const grants = { ...previous.config.channels[id], [name]: {
    repo: "vllm-project/vllm-metal", path: "recipes", role: "overlay", scope: { brands: ["Apple"] },
  } };
  const expanded = { ...policy, sources: { ...policy.sources, [name]: { mode: "pinned", ref: "v1.0.0" } } };
  const release = await candidate({ ...args, grants, policy: expanded, sources: [name] },
    async () => ({ sha: "a".repeat(40), tree_sha: "b".repeat(40) }));
  assert.deepEqual(release.config.channels[second][name].scope, grants[name].scope);
  assert.deepEqual(release.lock[second].vllm, previous.lock[id].vllm);
  assert.equal(release.manifest.coverage, "partial");
});
