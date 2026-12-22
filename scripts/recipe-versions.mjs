// Run from the controller repository root. Nothing in this tool pushes Git
// refs, changes a running deployment, or writes the lock for latest.
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import yaml from "js-yaml";
import { advance, buildIdentity, hash, REVISION } from "./lib/releases.mjs";
import { matchesSource, sourceVersions } from "./lib/source-versions.mjs";
import { validOrigin } from "../src/lib/version-catalog.js";
import { buildRelease, verifyDeployment } from "./lib/build-release.mjs";
import { candidate, loadRevision, policyFor, storeCandidate, writeCatalog } from "./lib/release-policy.mjs";

const { positionals: [action], values: args } = parseArgs({
  allowPositionals: true,
  options: {
    id: { type: "string" }, renderer: { type: "string" }, source: { type: "string", multiple: true },
    origin: { type: "string" }, catalog: { type: "string" }, generation: { type: "string" },
    fixes: { type: "boolean" }, web: { type: "boolean" }, exclude: { type: "string", multiple: true },
    poll: { type: "boolean" },
    from: { type: "string" }, to: { type: "string" }, local: { type: "boolean" },
  },
});
const file = args.local ? ".releases/catalog.json" : "versions/catalog.json";
const original = fs.readFileSync(file, "utf8");
const catalog = JSON.parse(original);

if (action === "sync") {
  // Only update a preview directory. Live origins require verified promotion.
  if (Object.keys(args).length) throw new Error("sync takes no overrides");
  const grants = yaml.load(fs.readFileSync("sources.yaml", "utf8")).channels.latest;
  const existing = fs.readdirSync("versions").filter(name => REVISION.test(name));
  const pending = [];
  for (const [version, policy] of Object.entries(sourceVersions())) {
    const line = catalog.channels[version];
    if (line && line.state !== policy.state) throw new Error(`Inconsistent channel policy: ${version}`);
    if (policy.state !== "active" || line?.hold) continue;
    const previous = line && loadRevision(catalog, line.current);
    if (line && catalog.revisions[line.current].origin) throw new Error(`Use create and promote for ${version}`);
    const ids = existing.filter(id => REVISION.exec(id)[1] === version);
    const number = 1 + Math.max(0, ...ids.map(id => Number(id.split("-r")[1])));
    const id = `${version}-r${number}`;
    const result = await candidate({
      id, line, policy, previous, grants, renderer: catalog.sourceRenderer,
    });
    if (!result) continue;
    const { manifest } = result;
    catalog.revisions[id] = {
      version, origin: null, coverage: manifest.coverage, excluded: manifest.excluded,
      digest: hash(JSON.stringify(manifest)), identity: buildIdentity(result),
    };
    catalog.channels[version] = { current: id, generation: manifest.generation + 1, state: policy.state };
    pending.push(result);
  }
  for (const result of pending) {
    storeCandidate(result);
    console.log(`Prepared ${result.manifest.id}`);
  }
  if (pending.length) writeCatalog(file, original, catalog);
  else console.log("No recipe changes");
} else if (action === "check") {
  if (!args.local) {
    for (const [version, policy] of Object.entries(sourceVersions())) {
      const line = catalog.channels[version];
      if (policy.state !== "active" || line?.hold) continue;
      const id = line?.current;
      if (!id || !matchesSource(policy, loadRevision(catalog, id))) {
        throw new Error(`${version}: out of sync with sources.yaml or latest.vllm. Run recipe-versions.mjs sync`);
      }
    }
  }
  const origins = new Set();
  for (const [id, record] of Object.entries(catalog.revisions)) {
    const { manifest } = loadRevision(catalog, id);
    if (record.coverage !== manifest.coverage || JSON.stringify(record.excluded) !== JSON.stringify(manifest.excluded)) {
      throw new Error(`${id}: incorrect coverage`);
    }
    if (record.origin && (!validOrigin(record.origin) || origins.has(record.origin))) throw new Error("Invalid origin");
    if (record.origin) origins.add(record.origin);
  }
  for (const [version, line] of Object.entries(catalog.channels)) {
    policyFor(version, line);
    if (!Number.isSafeInteger(line.generation) || line.generation < 1 ||
        catalog.revisions[line.current]?.version !== version) throw new Error(`Invalid channel ${version}`);
  }
  for (const id of fs.readdirSync("versions").filter(name => REVISION.test(name))) loadRevision(catalog, id);
  if (catalog.stable && catalog.revisions[catalog.stable]?.coverage !== "full") throw new Error("Invalid stable alias");
  console.log("Verified release manifests and channel pointers");
} else if (action === "diff") {
  const read = dir => JSON.parse(fs.readFileSync(path.join(dir, "artifacts.json")));
  const before = read(args.from);
  const after = read(args.to);
  const withoutSource = (dir, name) => {
    const recipe = JSON.parse(fs.readFileSync(path.join(dir, "public", name)));
    if (recipe.source?.repo) delete recipe.source;
    return JSON.stringify(recipe);
  };
  for (const name of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    if (before[name] === after[name]) continue;
    if (!before[name]) console.log("+", name);
    else if (!after[name]) console.log("-", name);
    else console.log(withoutSource(args.from, name) === withoutSource(args.to, name) ? "source" : "M", name);
  }
} else if (action === "init-local") {
  fs.mkdirSync(".releases", { recursive: true });
  fs.writeFileSync(".releases/catalog.json", original, { flag: "wx" });
} else {
  const { id, origin } = args;
  const version = REVISION.exec(id)?.[1];
  if (!version) throw new Error("Expected --id vX.Y.Z-rN. See versions/README.md");
  const line = catalog.channels[version];
  const policy = policyFor(version, line);
  if (action === "create") {
    if (fs.existsSync(path.join("versions", id))) throw new Error("Choose a new revision ID");
    if (args.poll && (policy.state !== "active" || args.source || args.renderer || args.exclude || !line)) {
      throw new Error("Polling requires an existing active channel and no manual overrides");
    }
    const previous = line && loadRevision(catalog, line.current);
    const grants = yaml.load(fs.readFileSync("sources.yaml", "utf8")).channels.latest;
    const sources = args.poll
      ? Object.keys(policy.sources).filter(name => policy.sources[name].mode === "track")
      : args.source;
    if (args.poll && !sources.length) {
      console.log("No tracking refs");
      process.exit(0);
    }
    const result = await candidate({
      id, line, policy, previous, grants, sources, fixes: args.fixes,
      renderer: args.renderer ?? (policy.sharedCore ? catalog.sourceRenderer : undefined), excluded: args.exclude,
    });
    if (result) {
      if (line?.hold && catalog.revisions[line.hold]?.identity === buildIdentity(result)) {
        throw new Error("Withdrawn build");
      }
      storeCandidate(result);
      console.log(`Created ${id}. Its alias is unchanged.`);
    } else console.log("No recipe changes");
  } else {
    const release = loadRevision(catalog, id);
    if (action === "build") {
      buildRelease(release.dir, release, args);
    } else if (["promote", "rollback", "stable"].includes(action)) {
      const generation = Number(args.generation);
      const target = action === "promote" ? origin : catalog.revisions[id]?.origin;
      if (!args.local && (!target?.startsWith("https://") || !args.catalog?.startsWith("https://"))) {
        throw new Error("Use --local for loopback deployments");
      }
      if (!validOrigin(args.catalog) || !validOrigin(target)) throw new Error("Invalid origins");
      if (policy.state === "archived") throw new Error("Archived channel");
      const next = advance(catalog, release.manifest, {
        action, generation, origin, digest: release.digest, identity: buildIdentity(release),
      });
      const artifacts = await verifyDeployment(release.manifest, target, args.catalog);
      if (!/^[0-9a-f]{64}$/.test(artifacts) ||
          (next.revisions[id].artifacts && next.revisions[id].artifacts !== artifacts)) throw new Error("Unexpected build");
      next.revisions[id].artifacts = artifacts;
      writeCatalog(file, original, next);
      console.log(`Updated ${file} only. ${version} generation ${next.channels[version].generation}`);
    } else throw new Error("Expected check, create, build, diff, init-local, promote, rollback or stable");
  }
}
