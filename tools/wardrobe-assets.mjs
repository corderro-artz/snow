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
    "outfits",
    "headwear",
    "cosmetics",
    "tattooCleanup",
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
  if (c.headwear)
    for (const hat of c.headwear) {
      const { byHead, rotationX, ...base } = hat;
      part(base);
      if (
        rotationX !== undefined &&
        rotationX !== 0 &&
        rotationX !== -Math.PI / 2
      )
        throw Error("Invalid hat orientation.");
      if (byHead !== undefined) {
        keys(
          byHead,
          c.heads.map((h) => h.id),
        );
        for (const fit of Object.values(byHead)) {
          keys(fit, ["model", "translation"]);
          part({ ...base, ...fit });
        }
      }
    }
  if (c.outfits) for (const item of c.outfits) part(item);
  if (
    c.tattooCleanup !== undefined &&
    (!Array.isArray(c.tattooCleanup) ||
      c.tattooCleanup.length > 32 ||
      !c.tattooCleanup.every(
        (pair) =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          pair.every((v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)),
      ))
  )
    throw Error("Invalid skin pigment mapping.");
  if (c.accessories) for (const item of c.accessories) part(item);
  keys(c.hairColors, ["base", "streak"]);
  if (c.cosmetics) keys(c.cosmetics, ["lips", "nails"]);
  for (const ramp of [
    ...Object.values(c.hairColors),
    ...Object.values(c.cosmetics ?? {}),
  ]) {
    keys(ramp, ["options", "source"]);
    for (const dye of ramp.options)
      keys(dye, ["id", "label", "swatch", "colors", "sameAsBase"]);
  }
  if (c.tiles) {
    keys(c.tiles, ["file", "columns", "rows"]);
    if (c.tiles.file !== "wardrobe-tiles.webp")
      throw Error("Invalid wardrobe art.");
    const { columns, rows } = c.tiles;
    if (
      ![columns, rows].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 64)
    )
      throw Error("Invalid wardrobe grid.");
    const seen = new Set();
    for (const group of [
      "heads",
      "tops",
      "bottoms",
      "shoes",
      "outfits",
      "headwear",
      "accessories",
    ]) {
      for (const item of c[group] ?? []) {
        if (item.tile === undefined) continue; // Legacy catalogs may use unillustrated labels.
        if (
          !Number.isSafeInteger(item.tile) ||
          item.tile < 0 ||
          item.tile >= columns * rows ||
          seen.has(item.tile)
        )
          throw Error("Invalid or duplicate wardrobe thumbnail.");
        seen.add(item.tile);
      }
    }
    result.add(c.tiles.file);
  }
  return result;
}
