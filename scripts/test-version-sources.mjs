import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import yaml from "js-yaml";
import { resolveFrontend } from "../src/lib/command-synthesis.js";
import { resolveReleaseTarget } from "./lib/release-inputs.mjs";
import { candidate, loadRevision } from "./lib/release-policy.mjs";
import { matchesSource, resolveAscend, sourceVersions } from "./lib/source-versions.mjs";

const name = "vllm-ascend";
const root = process.cwd();
const config = yaml.load(fs.readFileSync("sources.yaml", "utf8"));
const latest = JSON.parse(fs.readFileSync("sources.lock.json")).latest;
const catalog = JSON.parse(fs.readFileSync("versions/catalog.json"));
const policies = sourceVersions();
const current = version => loadRevision(catalog, catalog.channels[version].current);

test("only frozen Ascend overlays adapt legacy frontend flags, without changing the shared model", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "version-frontend-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.copyFileSync("taxonomy.yaml", path.join(dir, "taxonomy.yaml"));
  const taxonomy = yaml.load(fs.readFileSync("taxonomy.yaml", "utf8"));
  const core = { model: {}, variants: { default: { supported_hardware: ["xeon6"] } } };
  const variant = flag => ({
    supported_hardware: ["ascend_910c"], extra_env: { VLLM_USE_RUST_FRONTEND: flag, KEEP: "yes" },
  });
  const overlay = { variants: {
    w8a8: variant("1"), bf16: variant(0), invalid: variant("unknown"),
    conflict: { ...variant("1"), supported_frontends: ["python"] },
  } };
  const write = (file, data) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), yaml.dump(data));
  };
  write("ascend/overlays/org/model.yaml", overlay);
  const assemble = frozen => {
    write("core/models/org/model.yaml", core);
    write("sources.yaml", { frozen, channels: { test: {
      vllm: { local: "core", role: "core" },
      [name]: { local: "ascend", role: "overlay", scope: { brands: ["Huawei"] } },
    } } });
    execFileSync(process.execPath, [path.join(root, "scripts/assemble-content.mjs"), "--channel", "test"], {
      cwd: dir, env: { ...process.env, CI: "true", RECIPES_SOURCES: "sources.yaml", RECIPES_OVERRIDES: "", RECIPES_HIDDEN: "" },
    });
    return yaml.load(fs.readFileSync(path.join(dir, ".content/test/models/org/model.yaml"), "utf8"));
  };
  const recipe = assemble(true);
  const { w8a8, bf16, invalid, conflict } = recipe.variants;
  assert.equal(resolveFrontend(recipe, undefined, taxonomy, w8a8), "rust");
  assert.equal(resolveFrontend(recipe, "python", taxonomy, w8a8), "python");
  assert.equal(resolveFrontend(recipe, "auto", taxonomy, w8a8), "auto");
  assert.equal(resolveFrontend(recipe, undefined, taxonomy, bf16), "python");
  assert.deepEqual(w8a8.extra_env, { KEEP: "yes" });
  assert.deepEqual(recipe.model, core.model);
  assert.deepEqual(recipe.variants.default, core.variants.default);
  assert.deepEqual(invalid, overlay.variants.invalid);
  assert.deepEqual(conflict, overlay.variants.conflict);
  assert.deepEqual(assemble(false).variants.w8a8, overlay.variants.w8a8);
  core.model.default_frontend = "python";
  assert.deepEqual(assemble(true).variants.w8a8, overlay.variants.w8a8);
});

test("each active Ascend version has a separate tree and the exact shared main lock", () => {
  for (const [version, policy] of Object.entries(policies)) {
    if (policy.state === "archived") continue;
    const release = current(version);
    const { id } = release.manifest;
    assert.equal(matchesSource(policy, release), true);
    assert.deepEqual(release.lock[id].vllm, latest.vllm);
    assert.deepEqual(Object.keys(release.lock[id]).sort(), ["vllm", name]);
    assert.deepEqual(release.config.channels[id][name].scope, config.channels.latest[name].scope);
    assert.deepEqual(release.config.channels[id][name].defers_to, ["vllm"]);
    assert.equal(release.config.channels[id][name].versions, undefined);
    // Version names are independent of the runtime's release tags.
    assert.equal(release.manifest.runtime_sha, undefined);
  }
});

test("a branch update targets only the tracking version, never a commit on the same branch", async () => {
  const version = "v0.34.0";
  const policy = policies[version];
  const input = policy.sources[name];
  const target = resolveReleaseTarget({ root, source: name, repository: input.repo, baseRef: input.ref });
  assert.equal(target.manifest.version, version);
  assert.deepEqual(target.lock[target.manifest.id].vllm, latest.vllm);
  assert.throws(() => resolveReleaseTarget({ root, source: "vllm", baseRef: input.ref }), /matches 0/);
  const before = structuredClone(target.lock);
  const args = { id: version + "-r999", line: catalog.channels[version], policy, previous: target };
  const changed = await candidate(args, async (repo, ref) => {
    assert.deepEqual([repo, ref], [input.repo, input.ref]);
    return { sha: "1".repeat(40), tree_sha: "2".repeat(40) };
  });
  assert.deepEqual(target.lock, before);
  assert.deepEqual(changed.lock[args.id].vllm, latest.vllm);
  assert.equal(changed.lock[args.id][name].sha, "1".repeat(40));
  await assert.rejects(candidate({ ...args, sources: ["vllm"] }), /Cannot advance/);
  assert.equal(await candidate(args, async () => before[target.manifest.id][name]), null);
});

test("moving main refreshes a shared base without moving the pinned Ascend commit", async () => {
  const version = "v0.34.0rc1";
  const previous = current(version);
  const policy = structuredClone(policies[version]);
  const args = { id: version + "-r999", line: catalog.channels[version], policy, previous };
  const offline = () => assert.fail("a locked commit must not float");
  assert.equal(await candidate(args, offline), null);
  policy.sharedCore.sha = "a".repeat(40);
  policy.sharedCore.tree_sha = "b".repeat(40);
  assert.equal(matchesSource(policy, previous), false);
  const updated = await candidate(args, offline);
  assert.equal(matchesSource(policy, updated), true);
  assert.deepEqual(updated.lock[args.id][name], previous.lock[previous.manifest.id][name]);
  assert.deepEqual(previous.lock[previous.manifest.id].vllm, latest.vllm);
});

test("a fixed point must belong to the selected branch", async () => {
  const input = { repo: "example/vllm-ascend", ref: "release/old", commit: "d".repeat(40) };
  const resolve = async (repo, sha) => {
    assert.equal(repo, input.repo);
    assert.equal(sha, input.commit);
    return { sha, tree_sha: "0".repeat(40) };
  };
  for (const status of ["identical", "ahead", "behind", "diverged"]) {
    const pin = resolveAscend(input, "recipes", resolve, async url => {
      assert.ok(url.includes(input.commit + "...release%2Fold?"));
      return { status };
    });
    if (["behind", "diverged"].includes(status)) await assert.rejects(pin, /not on/);
    else assert.equal((await pin).sha, input.commit);
  }
});

test("reject ambiguous tracking, invalid commits and overrides of the main grant", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "source-versions-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "sources.lock.json"), JSON.stringify({ latest }));
  const data = structuredClone(config);
  const refs = data.channels.latest[name].versions;
  const read = () => {
    fs.writeFileSync(path.join(dir, "sources.yaml"), yaml.dump(data));
    return sourceVersions(dir);
  };
  refs["v0.33.0"] = { ...refs["v0.34.0"] };
  assert.throws(read, /Multiple versions/);
  refs["v0.33.0"].commit = "deadbeef";
  assert.throws(read, /full commit/);
  refs["v0.33.0"].commit = "c".repeat(40);
  assert.equal(read()["v0.33.0"].sources[name].mode, "pinned");
  refs["v0.33.0"].scope = {};
  assert.throws(read, /Invalid Ascend source/);
  delete refs["v0.33.0"];
  data.channels.latest.vllm.ref = "v0.34.0";
  assert.throws(read, /main lock/);
});
