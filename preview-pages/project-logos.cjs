// The upstream component references root-relative static SVGs. Pages serves
// this fork under /recipes/, so only the asset prefix changes at build time.
module.exports = (source) => source.replaceAll('src="/platform-logos/', 'src="/recipes/platform-logos/');
