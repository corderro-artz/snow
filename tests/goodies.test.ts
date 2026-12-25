import { describe, it, expect } from "vitest";
import { parseGoodies } from "../src/goodies";
import { readFileSync } from "node:fs";
const raw = JSON.parse(readFileSync("public/goodies.json", "utf8"));
describe("goodies", () => {
  it("admits four distinct native models matching their exact ID and dimensions", () => {
    expect(parseGoodies(raw)).toHaveLength(4);
  });
  it("rejects unbounded geometry, unexpected model paths and duplicate IDs", () => {
    for (const bad of [
      (g: any) => (g.size = [4, 2, 1]),
      (g: any) => (g.radius = Infinity),
      (g: any) => (g.model = "private/model.glb"),
      (g: any) => (g.id = "wool-ball"),
    ]) {
      const v = structuredClone(raw);
      bad(v.goodies[0]);
      expect(parseGoodies(v)).toEqual([]);
    }
  });
});
