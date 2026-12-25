import { expect, test } from "vitest";
import { GlobeSim, vec } from "../src/physics";
import { SnowBed } from "../src/snow-bed";
const rng = () => {
  let state = 1037;
  return () =>
    (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
};
const step = (s: GlobeSim, n: number) => {
  for (let i = 0; i < n; i++) s.advance(1 / 90);
};
const seededBed = (count = 160) => {
  const s = new GlobeSim(count, rng());
  s.setGroundLimit(100);
  for (const f of s.flakes) {
    f.p = vec(0.74, -0.985, 0.12);
    f.v = vec(0, -0.12, 0);
  }
  step(s, 280);
  return s;
};
test("a concentrated snowfall banks up, spreads to neighbors, and conserves real snowflakes", () => {
  const s = seededBed();
  const flakes = s.flakes.filter((f) => f.settled);
  expect(flakes.length).toBe(120);
  expect(s.settledCount).toBe(flakes.length);
  expect(
    Math.max(...flakes.map((f) => f.p.y)) -
      Math.min(...flakes.map((f) => f.p.y)),
  ).toBeGreaterThan(0.05);
  expect(
    Math.max(...flakes.map((f) => f.p.x)) -
      Math.min(...flakes.map((f) => f.p.x)),
  ).toBeGreaterThan(0.16);
  const g = new SnowBed();
  const rand = rng();
  for (let i = 0; i < 160; i++)
    g.deposit({ p: vec(0.7, -0.985, 0.12), v: vec(), seed: rand() * 6.28 });
  for (let i = 0; i < 180; i++) g.relax(0, -0.72, -0.65, 0);
  const heights = Array.from({ length: 44 }, (_, i) =>
    g.surface(-1 + ((i + 0.5) * 2) / 44, 0.12),
  );
  const peak = Math.max(...heights);
  expect(peak).toBeGreaterThan(-0.9);
  expect(
    Math.max(...heights.slice(1).map((x, i) => Math.abs(x - heights[i]))),
  ).toBeLessThan(0.033);
  expect(g.surface(0.7, -0.4)).toBeLessThan(g.surface(0.7, 0.12)); // No collisions across empty depth lanes.
  expect(g.count).toBe(160);
});
test("fresh falls collide with the top of a drift above the floor", () => {
  const s = seededBed();
  s.setSnowCount(161);
  s.setSnowCount(162);
  const f = s.flakes[161],
    top = s.flakes.filter((f) => f.settled).sort((a, b) => b.p.y - a.p.y)[0];
  f.p = vec(top.p.x, top.p.y + 0.012, top.p.z);
  f.v = vec(0, -0.3, 0);
  step(s, 40);
  expect(f.settled).toBe(true);
  expect(f.p.y).toBeGreaterThan(-0.95);
});
test("a modest tilt carries surface grains downhill without emptying the bank", () => {
  const s = seededBed();
  const mean = () =>
    s.flakes.filter((f) => f.settled).reduce((a, f) => a + f.p.x, 0) /
    s.settledCount;
  const start = mean();
  s.setTilt(vec(-0.57, -0.72, -0.65), true);
  step(s, 180);
  expect(s.settledCount).toBe(120);
  expect(mean()).toBeLessThan(start - 0.08);
});
test("gentle stir peels only the surface, hard inversion sheds the bed; grains settle again", () => {
  const s = seededBed(),
    prev = s.settledCount;
  const deep = s.flakes
    .filter((f) => f.settled)
    .sort((a, b) => a.p.y - b.p.y)[0];
  s.stir(0.16);
  expect(s.settledCount).toBeLessThan(prev);
  expect(s.settledCount).toBeGreaterThan(prev * 0.7);
  expect(deep.settled).toBe(true);
  s.setTilt(vec(0, 1, 0), true);
  step(s, 70);
  expect(s.settledCount).toBe(0);
  s.setTilt(vec(0, -0.72, -0.65));
  step(s, 90 * 32);
  expect(s.settledCount).toBeGreaterThan(80);
});
test("a directional swipe entrains airborne flakes and progressively breaks up packed snow", () => {
  const s = seededBed();
  const n = s.settledCount;
  s.drag(0.4, 0.15, 0.11, 0.03, true);
  expect(s.settledCount).toBeLessThan(n);
  expect(s.settledCount).toBeGreaterThan(n / 2);
  const loose = s.flakes.filter((f) => !f.settled && !f.glitter);
  expect(loose.some((f) => f.v.x > 0.08 && f.v.y > 0.05)).toBe(true);
  s.setGroundLimit(0);
  expect(s.settledCount).toBe(0);
  step(s, 240);
  expect(s.settledCount).toBe(0);
});
test("settled bank is deterministic and stays frozen in reduced motion, including a resize", () => {
  const a = seededBed(),
    b = seededBed();
  expect(a.flakes).toEqual(b.flakes);
  a.resize(0.43);
  a.quiet = true;
  const pose = JSON.stringify(a.flakes);
  a.stir(1.5);
  a.drag(0.6, 0.3, 0.35, 0.15, true);
  a.advance(1 / 60);
  expect(JSON.stringify(a.flakes)).toBe(pose);
  expect(a.settledCount).toBe(120);
});

test.each([-1, 1])(
  "tilting the glass face-up or face-down frees snow from the unloaded floor (%s)",
  (z) => {
    const s = seededBed(),
      total = s.settledCount;
    s.setTilt(vec(0, 0, z), true);
    step(s, 30);
    expect(s.settledCount).toBeGreaterThan(0);
    expect(s.settledCount).toBeLessThan(total);
    step(s, 240);
    expect(s.settledCount).toBe(0);
  },
);
