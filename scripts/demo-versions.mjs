// Run from the controller checkout with its dependencies installed.
// Start each channel's current revision. --history (formerly --include-r2)
// also starts every earlier revision in the catalog.
// --resume reopens this demo's own catalog without changing it.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { buildRelease, verifyDeployment } from "./lib/build-release.mjs";
import { loadRevision } from "./lib/release-policy.mjs";
import { buildIdentity, hash } from "./lib/releases.mjs";

const { values: args } = parseArgs({
  options: { resume: { type: "boolean" }, history: { type: "boolean" }, "include-r2": { type: "boolean" } },
});
const host = "127.0.0.1";
const gatewayPort = 4300;
const gateway = `http://${host}:${gatewayPort}`;
// Preserve the ports used by the first pilot, even when launching only current revisions.
const legacyPorts = { "v0.34.0-r1": 4334, "v0.35.0-r1": 4335, "v0.34.0-r2": 4336 };
const file = ".releases/catalog.json";
const read = (name) => JSON.parse(fs.readFileSync(name, "utf8"));
const children = new Set();

function stop(code) {
  for (const child of children) {
    if (!child.pid || child.exitCode != null) continue;
    // next dev launches a worker. A Windows signal to the CLI alone leaves it running.
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    } else child.kill("SIGTERM");
  }
  process.exit(code);
}
process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));

async function checkPort(port) {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(port, host, () => server.close(resolve));
  });
}

function buildOrReuse({ id, release, origin }, expected) {
  if (fs.existsSync(".releases")) {
    for (const entry of fs.readdirSync(".releases", { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith(id + "-")) continue;
      const root = path.resolve(".releases", entry.name);
      const stampFile = path.join(root, "public", "release.json");
      if (!fs.existsSync(stampFile) || !fs.existsSync(path.join(root, "node_modules/next/dist/bin/next"))) continue;
      const stamp = read(stampFile);
      if (stamp.id !== id || stamp.digest !== release.digest || stamp.origin !== origin || stamp.catalog !== gateway) continue;
      if (expected && stamp.artifacts_sha256 !== expected) continue;
      if (hash(fs.readFileSync(path.join(root, "public", "models.json"))) !== stamp.models_sha256) continue;
      console.log(`Reusing ${id} in ${root}`);
      return root;
    }
  }
  return buildRelease(release.dir, release, { origin, catalog: gateway, web: false });
}

async function start(root, origin, probe) {
  const env = { ...process.env, NODE_ENV: "development", NEXT_PUBLIC_SITE_URL: origin };
  for (const key of Object.keys(env)) {
    if (key.startsWith("RECIPES_") || ["GITHUB_TOKEN", "GH_TOKEN"].includes(key)) delete env[key];
  }
  const child = spawn(process.execPath, [
    "node_modules/next/dist/bin/next", "dev", "--hostname", host, "--port", new URL(origin).port,
  ], { cwd: root, stdio: "inherit", windowsHide: true, env });
  children.add(child);
  child.once("error", (error) => { console.error(error.message); stop(1); });
  child.once("exit", (code) => {
    children.delete(child);
    console.error(`Next.js at ${origin} exited (${code})`);
    stop(1);
  });
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    const response = await fetch(origin + probe, { signal: AbortSignal.timeout(10000), redirect: "error" }).catch(() => null);
    await response?.body?.cancel();
    if (response?.ok) return;
    await delay(500);
  }
  throw new Error(`Timed out waiting for ${origin}${probe}`);
}

function demoTargets(catalog) {
  const ids = new Set();
  for (const [version, { current }] of Object.entries(catalog.channels)) {
    if (catalog.revisions[current]?.version !== version) throw new Error(`${version}: missing or invalid current revision`);
    ids.add(current);
  }
  for (const [id, record] of Object.entries(catalog.revisions)) {
    if (!args.resume && record.origin != null) throw new Error(`${id}: existing origins are never replaced`);
    if (args.history || args["include-r2"] || (args.resume && record.origin != null)) ids.add(id);
  }
  const used = new Set([gatewayPort]);
  let nextPort = Math.max(...Object.values(legacyPorts)) + 1;
  return [...ids].map((id) => {
    const { origin: saved } = catalog.revisions[id];
    const port = legacyPorts[id] ?? (args.resume && saved ? Number(new URL(saved).port) : nextPort++);
    const origin = `http://${host}:${port}`;
    if (!port || port > 65535 || used.has(port) || origin === catalog.latest || (args.resume && saved !== origin)) {
      throw new Error(`${id}: expected a unique local demo origin. --resume only reopens previously bound revisions.`);
    }
    used.add(port);
    return { id, port, origin, release: loadRevision(catalog, id) };
  });
}

async function demo() {
  if (fs.existsSync(file) && !args.resume) throw new Error(`${file} exists. Use --resume for a previous demo.`);
  const catalog = read(args.resume ? file : "versions/catalog.json");
  const releases = demoTargets(catalog);
  await checkPort(gatewayPort);
  for (const { port } of releases) await checkPort(port);
  const env = { ...process.env, CI: "true" };
  for (const key of Object.keys(env)) if (key.startsWith("RECIPES_")) delete env[key];
  for (const script of ["sync-sources", "assemble-content"]) {
    execFileSync(process.execPath, [`scripts/${script}.mjs`], { stdio: "inherit", env });
  }
  execFileSync(process.execPath, ["scripts/build-recipes-api.mjs"], {
    stdio: "inherit", env: { ...env, RECIPES_CONTENT_DIR: path.resolve(".content/latest") },
  });
  execFileSync(process.execPath, ["scripts/fetch-provider-logos.mjs"], { stdio: "inherit", env });
  for (const target of releases) {
    target.root = buildOrReuse(target, catalog.revisions[target.id]?.artifacts);
    fs.cpSync("public/providers", path.join(target.root, "public/providers"), { recursive: true });
  }
  await start(process.cwd(), gateway, "/versions.json");
  for (const { root, origin, id, release } of releases) {
    await start(root, origin, "/release.json");
    const artifacts = await verifyDeployment(release.manifest, origin, gateway);
    if (args.resume) {
      if (catalog.revisions[id].artifacts !== artifacts) throw new Error(`${id} artifacts changed`);
    } else {
      // Bind verified local origins without promoting history or changing channel pointers.
      Object.assign(catalog.revisions[id], { origin, identity: buildIdentity(release), artifacts });
    }
  }
  if (!args.resume) fs.writeFileSync(file, JSON.stringify(catalog, null, 2) + "\n", { flag: "wx" });
  console.log(`\nReady at ${gateway}. Press Ctrl-C to stop.\n`);
  for (const { id } of releases) console.log(`${gateway}/v/${id}/`);
}

demo().catch((error) => { console.error(error.message); stop(1); });
