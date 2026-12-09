import { fileURLToPath } from "node:url";

export default {
  basePath: "/recipes",
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  experimental: { cpus: 2 },
  webpack(config) {
    config.module.rules.push({
      enforce: "pre",
      test: /PlatformLogos\.jsx$/,
      loader: fileURLToPath(new URL("./project-logos.cjs", import.meta.url)),
    });
    return config;
  },
};
