import { goodieAssets } from "./goodie-assets.mjs";
import { wardrobeAssets } from "./wardrobe-assets.mjs";
import { readFile, lstat, realpath } from "node:fs/promises";
import path from "node:path";
const clean = /^models\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.glb$/i;
export async function publicAssets(root, plugin) {
  const pub = path.resolve(root, "public"),
    manifestPath = path.join(pub, "keepsake.json"),
    spec = JSON.parse(await readFile(manifestPath, "utf8"));
  const names = new Set(["keepsake.json", "snowflake.svg", "keepsake.svg"]);
  if (!Array.isArray(spec.states) || !spec.states.length)
    throw Error("No model states.");
  if (spec.goodies === "goodies.json") {
    const file = path.join(pub, "goodies.json");
    for (const item of goodieAssets(JSON.parse(await readFile(file, "utf8"))))
      names.add(item);
  }
  if (spec.wardrobe === "wardrobe.json") {
    const file = path.join(pub, "wardrobe.json");
    for (const item of wardrobeAssets(JSON.parse(await readFile(file, "utf8"))))
      names.add(item);
  }
  for (const s of spec.states) {
    if (!clean.test(s.model)) throw Error("A model path is invalid.");
    names.add(s.model);
  }
  for (const name of names) {
    const file = path.resolve(pub, name);
    const stat = await lstat(file);
    if (
      !stat.isFile() ||
      (await realpath(file)) !==
        (await realpath(pub)) + path.sep + name.split("/").join(path.sep)
    )
      throw Error("Public assets must be ordinary files in public/.");
    plugin.addWatchFile(file);
    const source = await readFile(file);
    if (name.endsWith(".glb")) {
      if (
        source.length < 24 ||
        source.toString("ascii", 0, 4) !== "glTF" ||
        source.readUInt32LE(4) !== 2 ||
        source.readUInt32LE(8) !== source.length
      )
        throw Error("Model must be a valid self-contained GLB: " + name);
      const gltf = JSON.parse(
        source.toString("utf8", 20, 20 + source.readUInt32LE(12)),
      );
      if ([...(gltf.buffers ?? []), ...(gltf.images ?? [])].some((o) => o.uri))
        throw Error("Embed GLB textures and buffers before adding the model.");
    }
    plugin.emitFile({ type: "asset", fileName: name, source });
  }
}
