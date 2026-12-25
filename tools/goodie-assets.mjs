/** Only the named, self-contained public renders are ever allowed out of the private atelier. */
export function goodieAssets(c) {
  const extra = (o, keys) =>
    !o ||
    typeof o !== "object" ||
    Array.isArray(o) ||
    Object.keys(o).some((k) => !keys.includes(k));
  const ids = ["hot-coffee", "iced-coffee", "wool-ball", "almond-bar"];
  if (
    extra(c, ["goodies"]) ||
    !Array.isArray(c.goodies) ||
    c.goodies.length !== 4
  )
    throw Error("Invalid goodies inventory");
  const files = new Set(["goodies.json"]);
  for (const id of ids) {
    const g = c.goodies.find((v) => v?.id === id);
    if (
      extra(g, [
        "id",
        "label",
        "model",
        "thumbnail",
        "size",
        "radius",
        "swatch",
      ]) ||
      typeof g.label !== "string" ||
      !g.label.trim() ||
      g.label.length > 40 ||
      g.model !== "models/goodies/" + id + ".glb" ||
      g.thumbnail !== "models/goodies/" + id + ".png" ||
      !/^#[0-9a-f]{6}$/i.test(g.swatch) ||
      !Array.isArray(g.size) ||
      g.size.length !== 3 ||
      !g.size.every((v) => Number.isFinite(v) && v > 0 && v <= 1) ||
      !Number.isFinite(g.radius) ||
      g.radius <= 0 ||
      g.radius > 1
    )
      throw Error("Invalid goodies asset");
    files.add(g.model);
    files.add(g.thumbnail);
  }
  return files;
}
