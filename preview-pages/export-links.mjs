// Keep links embedded by the production Markdown renderer on this project site.
export function previewMarkdown(markdown, origin, id) {
  const native = origin + "/" + id;
  const preview = origin + "/recipes/" + id;
  return markdown
    .replaceAll(native + "/presets/", preview + "/presets/")
    .replaceAll(native + ".md?", preview + "/?format=md&")
    .replaceAll(native + ".json?", preview + "/?format=json&")
    .replaceAll(native + "#", preview + "/#")
    .replaceAll(native + "?", preview + "/?");
}

export function exportUrls(pageUrl, query) {
  const page = new URL(pageUrl);
  page.hash = "";
  page.search = query.toString();
  const as = (format) => {
    const url = new URL(page);
    url.searchParams.set("format", format);
    return url.href;
  };
  return { page: page.href, json: as("json"), md: as("md") };
}
