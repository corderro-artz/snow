import { describe, it, expect } from "vitest";
import raw from "../public/wardrobe.json";
import {
  parseCatalog,
  normalize,
  randomOutfit,
  selectedParts,
  colorPairs,
  recolor,
  outfitKey,
} from "../src/wardrobe";
const c = parseCatalog(raw),
  base = normalize(c, {});
describe("modular native wardrobe", () => {
  it("retains the original cuts and adds twenty-four distinct native pieces without product baking", () => {
    expect(c.tops.length).toBe(14);
    expect(c.bottoms.length).toBe(14);
    expect(c.heads.length).toBe(7);
    expect(c.shoes.length).toBe(7);
    const files = new Set(
      [
        ...c.heads,
        ...c.tops,
        ...c.bottoms,
        ...c.shoes,
        ...c.shoes.flatMap((s) => s.variants ?? []),
      ].map((x) => x.model),
    );
    expect(files.size).toBe(45);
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
