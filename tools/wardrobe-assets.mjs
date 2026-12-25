// Both the production build and preview reject private or unknown descriptor fields.
const keys = (value, allowed) => {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !allowed.includes(k))
  )
    throw Error("Unexpected wardrobe manifest field.");
};
const modelPath = /^models\/wardrobe\/[a-z0-9][a-z0-9-]*\.glb$/;
export function wardrobeAssets(c) {
  keys(c, [
    "version",
    "heads",
    "tops",
    "bottoms",
    "shoes",
    "hairColors",
    "accessories",
    "tiles",
  ]);
  if (c.version !== 1) throw Error("Unknown wardrobe format.");
  const result = new Set(["wardrobe.json"]);
  const part = (item, shoes = false) => {
    keys(item, [
      "id",
      "label",
      "model",
      "translation",
      "swatch",
      "tile",
      ...(shoes ? ["variants"] : []),
    ]);
    if (!modelPath.test(item.model)) throw Error("Invalid wardrobe path.");
    if (
      typeof item.label !== "string" ||
      item.label.length > 80 ||
      !Array.isArray(item.translation) ||
      item.translation.length !== 3 ||
      !item.translation.every((n) => Number.isFinite(n) && Math.abs(n) <= 4)
    )
      throw Error("Invalid wardrobe part.");
    result.add(item.model);
    if (item.variants) for (const v of item.variants) part(v);
  };
  for (const key of ["heads", "tops", "bottoms", "shoes"]) {
    if (!Array.isArray(c[key]) || !c[key].length)
      throw Error("Missing wardrobe slot.");
    for (const item of c[key]) part(item, key === "shoes");
  }
  if (c.accessories) for (const item of c.accessories) part(item);
  keys(c.hairColors, ["base", "streak"]);
  for (const ramp of Object.values(c.hairColors)) {
    keys(ramp, ["options", "source"]);
    for (const dye of ramp.options)
      keys(dye, ["id", "label", "swatch", "colors", "sameAsBase"]);
  }
  if (c.tiles) {
    keys(c.tiles, ["file", "columns", "rows"]);
    if (c.tiles.file !== "wardrobe-tiles.webp")
      throw Error("Invalid wardrobe art.");
    result.add(c.tiles.file);
  }
  return result;
}
