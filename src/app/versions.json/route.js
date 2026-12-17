import { readCatalog } from "../../lib/version-catalog.js";

export const dynamic = "force-dynamic";

export function GET() {
  const headers = { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" };
  const release = JSON.parse(process.env.RECIPES_RELEASE || "null");
  if (release) return Response.redirect(release.catalog + "/versions.json", 307);
  return Response.json(readCatalog(), { headers });
}
