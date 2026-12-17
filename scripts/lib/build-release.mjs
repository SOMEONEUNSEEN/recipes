import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { hash } from "./releases.mjs";
import { validOrigin } from "../../src/lib/version-catalog.js";

function outputs(dir, base = dir, files = {}) {
  for (const name of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, name);
    if (fs.statSync(file).isDirectory()) outputs(file, base, files);
    else if (name.endsWith(".json")) files[path.relative(base, file).split(path.sep).join("/")] = hash(fs.readFileSync(file));
  }
  return files;
}

// The release builder and previews run the same checks in isolated renderers.
// Only a release build may create a public/release.json stamp.
export function validateReleaseBuild(root, { id, excluded }, origin) {
  const file = (...parts) => path.join(root, ...parts);
  const env = { ...process.env, CI: "true" };
  if (origin) env.NEXT_PUBLIC_SITE_URL = origin;
  for (const key of Object.keys(env)) {
    if (key.startsWith("RECIPES_") || ["GITHUB_TOKEN", "GH_TOKEN", "NODE_ENV"].includes(key)) delete env[key];
  }
  env.RECIPES_HIDDEN = excluded.join(",");
  const run = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: "inherit", env });
  const unchanged = ["package.json", "pnpm-lock.yaml"].every(name =>
    fs.readFileSync(name).equals(fs.readFileSync(file(name))));
  if (unchanged && fs.existsSync("node_modules")) {
    fs.symlinkSync(path.resolve("node_modules"), file("node_modules"), "junction");
  } else {
    execFileSync("pnpm", ["install", "--frozen-lockfile", "--ignore-scripts"], {
      cwd: root, stdio: "inherit", env, shell: process.platform === "win32",
    });
  }
  run("scripts/sync-sources.mjs");
  run("scripts/assemble-content.mjs", "--strict");
  env.RECIPES_CONTENT_DIR = file(".content", id);
  run("scripts/build-recipes-api.mjs");
  run("--test", "scripts/test-api-invariants.mjs", "scripts/test-render-parity.mjs", "scripts/test-preset-links.mjs");
  delete env.RECIPES_CONTENT_DIR;
  return run;
}

// Run the historical renderer in a clean export. Each build has its own
// content, cache, public tree and Next build, even across concurrent jobs.
export function buildRelease(dir, { manifest, lock }, { catalog, origin, web }) {
  if (!validOrigin(catalog) || !validOrigin(origin) || catalog === origin) throw new Error("Expected two distinct origins");
  const { id, renderer } = manifest;
  fs.mkdirSync(".releases", { recursive: true });
  const root = fs.mkdtempSync(path.resolve(".releases", id + "-"));
  const file = (...parts) => path.join(root, ...parts);
  const tar = file("renderer.tar");
  execFileSync("git", ["-c", "core.autocrlf=false", "archive", "--format=tar", "-o", tar, renderer]);
  execFileSync("tar", ["--exclude=.claude", "-xf", tar], { cwd: root });
  fs.unlinkSync(tar);
  for (const name of ["sources.yaml", "sources.lock.json"]) fs.copyFileSync(path.join(dir, name), file(name));
  const run = validateReleaseBuild(root, manifest, origin);
  const artifacts = outputs(file("public"));
  const stamp = {
    ...manifest, origin, catalog, digest: hash(JSON.stringify(manifest)), sources: lock[id],
    dependencies_sha256: hash(fs.readFileSync(file("pnpm-lock.yaml"))),
    artifacts_sha256: hash(JSON.stringify(artifacts)), models_sha256: artifacts["models.json"],
  };
  fs.writeFileSync(file("artifacts.json"), JSON.stringify(artifacts, null, 2) + "\n");
  fs.writeFileSync(file("public", "release.json"), JSON.stringify(stamp, null, 2) + "\n");
  if (web) {
    run("scripts/fetch-provider-logos.mjs");
    run("node_modules/next/dist/bin/next", "build");
  }
  console.log(`Validated ${id} in ${root}`);
  return root;
}

export async function verifyDeployment(manifest, origin, catalog) {
  if (!validOrigin(origin) || origin === catalog) throw new Error("Invalid deployment origin");
  const get = async (route, status = 200) => {
    const response = await fetch(origin + route, { redirect: "error", signal: AbortSignal.timeout(60000) });
    if (response.status !== status || response.headers.get("x-recipes-revision") !== manifest.id) {
      throw new Error(`Unexpected revision or HTTP status for ${route}`);
    }
    return response.text();
  };
  const stamp = JSON.parse(await get("/release.json"));
  if (stamp.digest !== hash(JSON.stringify(manifest)) || stamp.id !== manifest.id ||
      stamp.origin !== origin || stamp.catalog !== catalog) throw new Error("Wrong deployment");
  const models = await get("/models.json");
  if (hash(models) !== stamp.models_sha256) throw new Error("Invalid index digest");
  const model = JSON.parse(models).find(m => !m.derived_from);
  if (!model || !/^\/[\w.-]+\/[\w.-]+$/.test(model.url)) throw new Error("Missing model");
  JSON.parse(await get(model.url + ".json"));
  const rejected = JSON.parse(await get(model.url + ".json?hardware=__unsupported__", 422));
  if (rejected.error !== "unsupported_selection" || rejected.revision !== manifest.id) {
    throw new Error("Deployment did not reject an unsupported selection");
  }
  if (!(await get(model.url + ".md")).includes(manifest.id)) throw new Error("Missing Markdown revision");
  await get(model.url);
  return stamp.artifacts_sha256;
}
