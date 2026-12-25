import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { globeIcon } from "./pwa-icons.mjs";
const manifest = {
  id: "./",
  name: "Snowglobe",
  short_name: "Snowglobe",
  description: "A pocket-sized voxel snowglobe.",
  lang: "en",
  start_url: "./",
  scope: "./",
  display: "standalone",
  background_color: "#0a1d2a",
  theme_color: "#0a1d2a",
  icons: [
    {
      src: "./app-192.png",
      sizes: "192x192",
      type: "image/png",
      purpose: "any",
    },
    {
      src: "./app-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "any",
    },
    {
      src: "./app-maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  ],
};
export function installableGlobe() {
  return {
    name: "installable-snowglobe",
    apply: "build",
    enforce: "post",
    transformIndexHtml: {
      order: "post",
      handler() {
        return [
          {
            tag: "link",
            attrs: { rel: "manifest", href: "./manifest.webmanifest" },
          },
          {
            tag: "link",
            attrs: {
              rel: "apple-touch-icon",
              sizes: "180x180",
              href: "./apple-touch-icon.png",
            },
          },
          ...[
            ["mobile-web-app-capable", "yes"],
            ["apple-mobile-web-app-capable", "yes"],
            ["apple-mobile-web-app-title", "Snowglobe"],
            ["apple-mobile-web-app-status-bar-style", "default"],
          ].map(([name, content]) => ({
            tag: "meta",
            attrs: { name, content },
          })),
        ];
      },
    },
    generateBundle: {
      order: "post",
      async handler(_output, bundle) {
        const appFiles = {
          "manifest.webmanifest": JSON.stringify(manifest, null, 2) + "\n",
          "app-192.png": globeIcon(192),
          "app-512.png": globeIcon(512),
          "app-maskable-512.png": globeIcon(512),
          "apple-touch-icon.png": globeIcon(180),
        };
        for (const [fileName, source] of Object.entries(appFiles))
          this.emitFile({ type: "asset", fileName, source });
        const entries = new Map(
          Object.entries(bundle).map(([key, item]) => [
            key,
            item.type === "chunk" ? item.code : item.source,
          ]),
        );
        for (const [key, source] of Object.entries(appFiles))
          entries.set(key, source);
        // Inventory comes from Vite's emitted bundle, never from walking the source tree.
        if (!entries.has("index.html")) this.error("PWA shell was not emitted");
        const files = Object.fromEntries(
          [...entries]
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([file, data]) => [
              file,
              "sha256-" + createHash("sha256").update(data).digest("base64"),
            ]),
        );
        const required = Object.keys(files).filter((f) => !f.endsWith(".glb"));
        const config = JSON.parse(
          Buffer.from(entries.get("keepsake.json")).toString(),
        );
        const catalog = entries.has("wardrobe.json")
          ? JSON.parse(Buffer.from(entries.get("wardrobe.json")).toString())
          : undefined;
        if (catalog) {
          const shoe = catalog.shoes[0];
          required.push(
            catalog.heads[0].model,
            (catalog.tops.find((t) => t.id === "heart") ?? catalog.tops[0])
              .model,
            catalog.bottoms[0].model,
            (shoe.variants?.[0] ?? shoe).model,
          );
        }
        required.push(config.states[0].model); // full-look fallback even if WebGL/catalog setup fails
        if (required.some((f) => !Object.hasOwn(files, f)))
          this.error("Missing initial offline model");
        const template = await readFile(
          new URL("./pwa-worker.template.js", import.meta.url),
          "utf8",
        );
        const inventory = JSON.stringify({ files, required });
        const version = createHash("sha256")
          .update(inventory)
          .update(template)
          .digest("hex")
          .slice(0, 24);
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source: template.replace(
            "__SNOW_BUILD__",
            JSON.stringify({ files, required, version }),
          ),
        });
      },
    },
  };
}
