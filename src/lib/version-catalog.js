import fs from "node:fs";

export function validOrigin(value) {
  try {
    const url = new URL(value);
    return value === url.origin && (url.protocol === "https:" ||
      (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)));
  } catch {
    return false;
  }
}

// Baselines can be used for source validation before a deployment exists.
// Never expose such entries as destinations in the picker or the gateway.
export function publishedCatalog(input) {
  const revisions = {};
  for (const [id, revision] of Object.entries(input.revisions)) {
    if (!validOrigin(revision.origin) || !/^v\d+\.\d+\.\d+(rc\d*)?-r[1-9]\d*$/.test(id) ||
        !id.startsWith(revision.version + "-r")) continue;
    revisions[id] = { ...revision, manifest: revision.origin + "/release.json" };
  }
  const channels = Object.fromEntries(Object.entries(input.channels)
    .filter(([version, line]) => revisions[line.current]?.version === version));
  const stable = revisions[input.stable]?.coverage === "full" ? input.stable : null;
  return { schema_version: 1, latest: input.latest, channels, revisions, stable };
}

export function readCatalog() {
  const local = ".releases/catalog.json";
  const file = process.env.NODE_ENV === "development" && fs.existsSync(local) ? local : "versions/catalog.json";
  return publishedCatalog(JSON.parse(fs.readFileSync(file, "utf8")));
}

export function resolveLink(catalog, requestUrl) {
  const { pathname, search } = new URL(requestUrl);
  const [, alias, rest = "/"] = pathname.match(/^\/v\/([a-z0-9.-]+)(\/.*)?$/) || [];
  if (!alias || rest.startsWith("//")) return null;
  const id = alias === "stable" ? catalog.stable : catalog.channels[alias]?.current ?? alias;
  if (id === "latest" && !catalog.latest) return { id, location: rest + search };
  const target = id === "latest" ? catalog.latest : catalog.revisions[id]?.origin;
  if (!validOrigin(target)) return null;
  return { id, location: target + rest + search };
}
