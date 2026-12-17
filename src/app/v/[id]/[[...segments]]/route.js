import { readCatalog, resolveLink } from "../../../../lib/version-catalog.js";

export const dynamic = "force-dynamic";

export function GET(request) {
  const headers = { "Cache-Control": "no-store" };
  const release = JSON.parse(process.env.RECIPES_RELEASE || "null");
  if (release) {
    const { pathname, search } = new URL(request.url);
    return Response.redirect(release.catalog + pathname + search, 307);
  }
  const result = resolveLink(readCatalog(), request.url);
  if (!result) return Response.json({ error: "unknown_recipe_version" }, { status: 404, headers });
  headers.Location = result.location;
  headers["X-Recipes-Revision"] = result.id;
  return new Response(null, { status: 307, headers });
}
