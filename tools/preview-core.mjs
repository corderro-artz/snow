import { installFiles } from "./pwa-files.mjs";
import { goodieAssets } from "./goodie-assets.mjs";
import { wardrobeAssets } from "./wardrobe-assets.mjs";
import http from "node:http";
import path from "node:path";
import { readFile, lstat, realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const defaultRoot = fileURLToPath(new URL("../dist/", import.meta.url));
const types = {
  ".webmanifest": "application/manifest+json",
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".css": "text/css",
  ".glb": "model/gltf-binary",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
};
export async function approvedPaths(root = defaultRoot) {
  const cfg = JSON.parse(
      await readFile(path.join(root, "keepsake.json"), "utf8"),
    ),
    html = await readFile(path.join(root, "index.html"), "utf8");
  const names = new Set([
    ...installFiles,
    "index.html",
    "keepsake.json",
    "snowflake.svg",
    "keepsake.svg",
  ]);
  for (const match of html.matchAll(
    /(?:src|href)="(?:\.\/)?(assets\/[a-zA-Z0-9_-]+\.(?:js|css))"/g,
  ))
    names.add(match[1]);
  if (cfg.goodies === "goodies.json") {
    const file = path.join(root, "goodies.json");
    for (const item of goodieAssets(JSON.parse(await readFile(file, "utf8"))))
      names.add(item);
  }
  if (cfg.wardrobe === "wardrobe.json") {
    const file = path.join(root, "wardrobe.json");
    for (const item of wardrobeAssets(JSON.parse(await readFile(file, "utf8"))))
      names.add(item);
  }
  for (const st of cfg.states)
    if (/^models\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.glb$/i.test(st.model))
      names.add(st.model);
  return names;
}
export function serve({
  host = "127.0.0.1",
  port = 4173,
  prefix = "/",
  root = defaultRoot,
} = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      if (!["GET", "HEAD"].includes(req.method)) throw Error();
      const url = new URL(req.url, "http://localhost"),
        pathname = decodeURIComponent(url.pathname);
      if (!pathname.startsWith(prefix)) throw Error();
      const name = pathname.slice(prefix.length) || "index.html";
      const allow = await approvedPaths(root);
      if (!allow.has(name)) throw Error();
      const file = path.resolve(root, name);
      const canonical = path.join(await realpath(root), ...name.split("/"));
      if (!(await lstat(file)).isFile() || (await realpath(file)) !== canonical)
        throw Error();
      const data = await readFile(file);
      res.writeHead(200, {
        "Content-Type": types[path.extname(file)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(req.method === "HEAD" ? undefined : data);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    }
  });
  server.on("error", (err) => {
    console.error(err.message);
    process.exit(1);
  });
  return server.listen(port, host, () =>
    console.log(
      "Snowglobe: http://" +
        (host === "0.0.0.0" ? "YOUR-LAN-IP" : host) +
        ":" +
        port +
        prefix,
    ),
  );
}
