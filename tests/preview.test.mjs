import { goodieAssets } from "../tools/goodie-assets.mjs";
import { readFile } from "node:fs/promises";
import { wardrobeAssets } from "../tools/wardrobe-assets.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { serve, approvedPaths } from "../tools/preview-core.mjs";
test("built preview serves only manifest assets and HTML dependencies", async () => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "snow-public-only-"));
  const root = path.join(workspace, "dist");
  let server;
  try {
    await mkdir(path.join(root, "models"), { recursive: true });
    await mkdir(path.join(root, "assets"));
    await Promise.all(
      Object.entries({
        "index.html": '<script src="./assets/example.js"></script>',
        "keepsake.json": JSON.stringify({
          states: [{ model: "models/demo.glb" }],
        }),
        "models/demo.glb": "public-model",
        "assets/example.js": "public-code",
        "unlisted.txt": "synthetic-only",
      }).map(([f, v]) => writeFile(path.join(root, f), v)),
    );
    await writeFile(
      path.join(workspace, "source-only.txt"),
      "synthetic-source",
    );
    const names = await approvedPaths(root);
    assert(!names.has("unlisted.txt"));
    server = serve({ root, host: "127.0.0.1", port: 0, prefix: "/snow/" });
    await once(server, "listening");
    const url = "http://127.0.0.1:" + server.address().port + "/snow/";
    assert.equal(
      await (await fetch(url + "models/demo.glb")).text(),
      "public-model",
    );
    assert.equal((await fetch(url + "assets/example.js")).status, 200);
    assert.equal((await fetch(url + "source-only.txt")).status, 404);
    assert.equal((await fetch(url + "unlisted.txt")).status, 404);
    assert.equal(
      (await fetch(url + "keepsake.json", { method: "HEAD" })).status,
      200,
    );
  } finally {
    if (server) await new Promise((r) => server.close(r));
    await rm(workspace, { recursive: true, force: true });
  }
});

test("public wardrobe includes all listed native modules including one-pieces and rejects unknown or private descriptor fields", async () => {
  const c = JSON.parse(
    await readFile(new URL("../public/wardrobe.json", import.meta.url), "utf8"),
  );
  const allow = wardrobeAssets(c);
  const listed = new Set(
    [
      ...c.heads,
      ...c.tops,
      ...c.bottoms,
      ...c.outfits,
      ...c.shoes,
      ...c.shoes.flatMap((s) => s.variants ?? []),
      ...c.accessories,
      ...c.headwear,
      ...c.headwear.flatMap((h) => Object.values(h.byHead ?? {})),
    ].map((p) => p.model),
  );
  assert.equal(allow.size, listed.size + 2);
  for (const file of listed) assert(allow.has(file));
  assert(allow.has("wardrobe-tiles.webp"));
  assert(!allow.has("models/wardrobe/unlisted.glb"));
  assert(!allow.has("private/photos.jpg"));
  for (const change of [
    (x) => (x.provenance = "private"),
    (x) => (x.shoes[0].tile = x.heads[0].tile),
    (x) => (x.headwear[1].tile = x.tiles.rows * x.tiles.columns),
    (x) => (x.heads[0].privateSource = "example"),
    (x) => (x.shoes.at(-1).variants[0].recipe = "example"),
    (x) => (x.hairColors.base.options[0].privateNote = "example"),
    (x) =>
      (x.headwear[0].byHead = {
        untrusted: {
          model: "models/wardrobe/test.glb",
          translation: [0, 0, 0],
        },
      }),
    (x) => (x.headwear[0].rotationX = 123),
    (x) => (x.outfits[0].model = "../private.glb"),
    (x) => (x.outfits[0].privateSource = "private"),
    (x) => (x.tattooCleanup = [["#aaaaaa", "private"]]),
    (x) => (x.tiles.file = "source.jpg"),
    (x) => (x.heads[0].model = "../private.glb"),
  ]) {
    const copy = structuredClone(c);
    change(copy);
    assert.throws(() => wardrobeAssets(copy));
  }
});

test("goodies allowlist rejects unknown files, private descriptors, oversized or duplicated items", async () => {
  const c = JSON.parse(
    await readFile(new URL("../public/goodies.json", import.meta.url), "utf8"),
  );
  const names = goodieAssets(c);
  assert.equal(names.size, 9);
  assert(names.has("models/goodies/wool-ball.glb"));
  for (const mutate of [
    (v) => (v.goodies[0].source = "private"),
    (v) => v.goodies.push(v.goodies[0]),
    (v) => (v.goodies[1].id = "hot-coffee"),
    (v) => (v.goodies[2].thumbnail = "../private.jpg"),
    (v) => (v.goodies[3].model = "models/wardrobe/head-bun.glb"),
    (v) => (v.goodies[2].size = [5, 1, 1]),
  ]) {
    const fail = structuredClone(c);
    mutate(fail);
    assert.throws(() => goodieAssets(fail));
  }
});
