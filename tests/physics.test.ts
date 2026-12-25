import { test, expect } from "vitest";
import { GlobeSim, tilt, vec, screenSpace, confine } from "../src/physics";
import { parseConfig, fallback } from "../src/config";
test.each([
  [0, 0, 0, 0, 0, -1],
  [90, 0, 0, 0, -1, 0],
  [-90, 0, 0, 0, 1, 0],
  [0, 90, 0, 1, 0, 0],
  [90, 0, 90, 1, 0, 0],
  [90, 0, 270, -1, 0, 0],
  [90, 0, 180, 0, 1, 0],
])("gravity %s,%s @ %s", (b, g, a, x, y, z) => {
  let t = tilt(b, g, a);
  expect(t.x).toBeCloseTo(x);
  expect(t.y).toBeCloseTo(y);
  expect(t.z).toBeCloseTo(z);
});
test("complete grip rotations preserve magnitude", () => {
  for (let b = -180; b <= 180; b += 9)
    for (let g = -90; g <= 90; g += 18)
      for (const a of [0, 90, 180, 270]) {
        const v = tilt(b, g, a);
        expect(Math.hypot(v.x, v.y, v.z)).toBeCloseTo(1, 9);
      }
});
test("90 degree screen turn rotates accel", () =>
  expect(screenSpace(vec(1, 0, 0), 90).y).toBeCloseTo(1));
test("soft bounce does not reverse inward velocity", () => {
  let b = { p: vec(4, -3, 8), v: vec(2, 1, -1) };
  confine(b, vec(1, 1, 1), 0.25);
  expect(b).toEqual({ p: vec(1, -1, 1), v: vec(-0.5, 1, -1) });
});
test("shake, settling and bounds under repeated rotation/resizing", () => {
  let s = new GlobeSim(25);
  for (let i = 0; i < 430; i++) {
    if (i % 70 === 0) {
      s.resize(i % 140 ? 0.48 : 2.2);
      s.target = tilt(i - 90, 45, i % 180);
      s.stir(3);
    }
    s.advance(1 / 30);
    for (const [body, l] of [
      [s.body, s.heroBounds()],
      ...s.flakes.map((f) => [f, vec(s.aspect, 0.99, 0.45)]),
    ] as const) {
      for (const k of ["x", "y", "z"] as const)
        expect(Math.abs((body as typeof s.body).p[k])).toBeLessThanOrEqual(
          (l as typeof s.target)[k] + 0.0001,
        );
    }
  }
  let e = s.energy;
  for (let i = 0; i < 600; i++) s.advance(1 / 60);
  expect(s.energy).toBeLessThan(e * 0.01);
});
test("quiet mode changes no pose or particles even when stirred", () => {
  const s = new GlobeSim(10);
  s.quiet = true;
  const snapshot = JSON.stringify([s.body, s.flakes]);
  s.stir();
  s.advance(1);
  expect(JSON.stringify([s.body, s.flakes])).toBe(snapshot);
});
test("fixed-step consistency", () => {
  const a = new GlobeSim(0),
    b = new GlobeSim(0);
  for (let i = 0; i < 90; i++) a.advance(1 / 90);
  for (let i = 0; i < 45; i++) b.advance(1 / 45);
  expect(b.body.p.y).toBeCloseTo(a.body.p.y, 7);
});
test("manifest ignores external, traversal, invalid and duplicate models", () => {
  const s = (id: string, model: string) => ({ id, label: id, model });
  expect(
    parseConfig({
      states: [
        s("a", "models/a.glb"),
        s("a", "models/b.glb"),
        s("b", "https://x.test/b.glb"),
        s("c", "models/../b.glb"),
        s("d", "models/valid/state.glb"),
      ],
    }).states.map((x) => x.id),
  ).toEqual(["a", "d"]);
  expect(parseConfig(null)).toEqual(fallback);
});
