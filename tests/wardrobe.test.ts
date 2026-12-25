import { describe, it, expect } from "vitest";
import raw from "../public/wardrobe.json";
import {
  parseCatalog,
  normalize,
  randomOutfit,
  selectedParts,
  colorPairs,
  recolor,
  wornModules,
  moduleDyes,
  outfitKey,
} from "../src/wardrobe";
const c = parseCatalog(raw),
  base = normalize(c, {});
describe("modular native wardrobe", () => {
  it("retains every original slot and exposes additional garments as native modules", () => {
    expect(c.tops.length).toBeGreaterThan(14);
    expect(c.bottoms.length).toBeGreaterThan(14);
    expect(c.outfits!.length).toBeGreaterThanOrEqual(8);
    expect(c.heads.length).toBe(12);
    expect(c.shoes.length).toBe(7);
    const files = new Set(
      [
        ...c.heads,
        ...c.tops,
        ...c.bottoms,
        ...c.outfits!,
        ...c.shoes,
        ...c.shoes.flatMap((s) => s.variants ?? []),
      ].map((x) => x.model),
    );
    expect(files.size).toBe(
      c.tops.length +
        c.bottoms.length +
        c.outfits!.length +
        c.heads.length +
        10,
    );
    expect(c.shoes.find((x) => x.id === "barefoot")?.variants?.length).toBe(4);
  });
  it("defaults corrupt slots independently without losing the rest", () => {
    const o = normalize(c, {
      ...base,
      head: "braid",
      top: "../private",
      bottom: "olive-cargos",
      shoe: "barefoot",
      polish: "cherry",
    });
    expect(o.top).toBe(base.top);
    expect(o.head).toBe("braid");
    expect(selectedParts(c, o).shoe.id).toBe("cherry");
    expect(o.bottom).toBe("olive-cargos");
  });
  it("refuses unsupported module paths, duplicate IDs and unsafe transforms", () => {
    for (const kind of ["path", "duplicate", "offset"]) {
      const r = structuredClone(raw) as any;
      if (kind === "path")
        r.tops[0].model = "models/wardrobe/../../private.glb";
      if (kind === "duplicate") r.tops[1].id = r.tops[0].id;
      if (kind === "offset") r.heads[0].translation[0] = Infinity;
      expect(() => parseCatalog(r)).toThrow();
    }
  });
  it("always randomizes a complete look, even with constant RNG", () => {
    const o = randomOutfit(c, base, () => 0);
    expect(outfitKey(o)).not.toBe(outfitKey(base));
    expect(Object.keys(selectedParts(c, o)).length).toBe(4);
  });
  it("turns streaks off without losing the saved hue, including legacy match-base saves", () => {
    const off = normalize(c, {
      ...base,
      streak: "rose",
      streakEnabled: false,
      tattoos: false,
    });
    const legacy = normalize(c, {
      ...off,
      streak: "none",
      streakEnabled: undefined,
    });
    expect(legacy.streakEnabled).toBe(false);
    expect(legacy.streak).toBe("champagne");
    expect(
      normalize(c, { ...base, streak: "ice", streakEnabled: undefined })
        .streakEnabled,
    ).toBe(true);
    expect(colorPairs(c, off)).toEqual(colorPairs(c, legacy));
    expect(colorPairs(c, { ...off, streakEnabled: true })).not.toEqual(
      colorPairs(c, off),
    );
    expect(randomOutfit(c, off, () => 0.99)).toMatchObject({
      streak: "rose",
      streakEnabled: false,
      tattoos: false,
    });
    expect(randomOutfit(c, off, () => 0)).toMatchObject({
      streakEnabled: true,
      tattoos: false,
    });
  });
  it("wears one whole garment instead of separates and keeps heads, glasses and shoes independent", () => {
    const one = normalize(c, {
      ...base,
      top: "rust-hoodie",
      bottom: "olive-cargos",
      onePiece: c.outfits![0].id,
      glasses: "glasses",
      shoe: "barefoot",
      polish: "cherry",
    });
    expect(wornModules(c, one).map((x) => x.key)).toEqual([
      "head",
      "onePiece",
      "shoe",
      "glasses",
    ]);
    expect(wornModules(c, one).find((x) => x.key === "shoe")?.part.id).toBe(
      "cherry",
    );
    expect(
      wornModules(c, normalize(c, { ...one, onePiece: "unknown" })).map(
        (x) => x.part.id,
      ),
    ).toEqual(["straight", "rust-hoodie", "olive-cargos", "cherry", "glasses"]);
    expect(normalize(c, {})).toMatchObject({
      top: "heart",
      onePiece: "none",
      streakEnabled: true,
      tattoos: true,
    });
  });
  it("changes only exact opaque pigment matches, without reprocessing replaced pigments", () => {
    const data = new Uint8ClampedArray([
      1, 2, 3, 255, 4, 5, 6, 255, 1, 2, 4, 255, 1, 2, 3, 0,
    ]);
    recolor(data, [
      ["#010203", "#040506"],
      ["#040506", "#070809"],
    ]);
    expect([...data]).toEqual([
      4, 5, 6, 255, 7, 8, 9, 255, 1, 2, 4, 255, 1, 2, 3, 0,
    ]);
    expect(colorPairs(c, base)).toHaveLength(0);
    const pairs = colorPairs(c, { ...base, base: "auburn", streak: "none" });
    expect(pairs).toHaveLength(9);
    expect(pairs[5][1]).toBe(
      c.hairColors.base.options.find((x) => x.id === "auburn")!.colors[1],
    );
  });
});

import { fittingFrame } from "../src/fitting-frame";
it("frames a complete figure above or beside the open picker, without changing the camera", () => {
  for (const [w, h, x, y] of [
    [390, 844, 10, 445],
    [844, 390, 520, 65],
    [820, 1180, 502, 65],
    [1280, 800, 966, 65],
  ]) {
    const f = fittingFrame(w, h, { left: x, top: y })!;
    const cy = ((1 - f.y) * h) / 2,
      cx = w / 2 + (f.x * h) / 2,
      ph = (f.scale * h) / 2,
      pw = ph * 0.54;
    expect(cx - pw / 2).toBeGreaterThan(0);
    expect(cy - ph / 2).toBeGreaterThan(0);
    expect(cy + ph / 2).toBeLessThan(h);
    expect(x < 20 ? cy + ph / 2 < y : cx + pw / 2 < x).toBe(true);
  }
});

it("routes lip and nail pigments only to their actual modules, separately from hair, toes and ink", () => {
  const o = normalize(c, {
    ...base,
    lips: "cherry",
    nails: "cherry",
    polish: "ink",
    tattoos: false,
    streakEnabled: false,
  });
  const lip = c.cosmetics!.lips.source[0],
    nail = c.cosmetics!.nails.source[0];
  expect(moduleDyes(c, o, "head").map((x) => x[0])).toContain(lip);
  for (const k of ["top", "onePiece"])
    expect(moduleDyes(c, o, k).map((x) => x[0])).toContain(nail);
  expect(moduleDyes(c, o, "bottom")).toEqual(c.tattooCleanup);
  expect(moduleDyes(c, o, "shoe")).toEqual([]);
  expect(moduleDyes(c, o, "glasses")).toEqual([]);
  expect(moduleDyes(c, o, "head").map((x) => x[0])).not.toContain(nail);
  expect(moduleDyes(c, o, "top").map((x) => x[0])).not.toContain(lip);
});

it("defaults to actual sneakers independently of catalog order and preserves saved barefoot", () => {
  const reordered = { ...c, shoes: [...c.shoes].reverse() };
  for (const input of [null, {}, { shoe: "retired-shoe" }, { shoe: null }]) {
    const o = normalize(reordered, input);
    expect(o.shoe).toBe("court-sneaker");
    expect(selectedParts(reordered, o).shoe.model).toBe(
      "models/wardrobe/court-sneaker.glb",
    );
  }
  const bare = normalize(reordered, { shoe: "barefoot", polish: "cherry" });
  expect(bare).toMatchObject({ shoe: "barefoot", polish: "cherry" });
});
