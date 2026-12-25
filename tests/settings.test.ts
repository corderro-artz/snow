import { test, expect } from "vitest";
import { GlobeSim, vec } from "../src/physics";
import { defaults, parsePreferences, snowColors } from "../src/preferences";
test("preferences validate bad storage, enforce limits and provide three distinct pale default colors", () => {
  expect(
    parsePreferences({
      snow: 9999,
      ground: -30,
      palette: "x",
      custom: "url()",
      wallpaper: "x",
    }),
  ).toEqual({ ...defaults, snow: 1200, ground: 0 });
  expect(snowColors(defaults)).toHaveLength(3);
  expect(new Set(snowColors(defaults)).size).toBe(3);
});
test("desktop impulse is stronger than touch and remains bounded under large drags", () => {
  const a = new GlobeSim(30),
    b = new GlobeSim(30);
  a.drag(0.5, 0.4, 0.5, 0.4, true);
  b.drag(0.5, 0.4, 0.5, 0.4, false);
  expect(Math.hypot(a.body.v.x, a.body.v.y)).toBeGreaterThan(
    Math.hypot(b.body.v.x, b.body.v.y),
  );
  expect(a.target.x).toBeGreaterThan(b.target.x);
  for (let i = 0; i < 250; i++) {
    a.drag(99, -99, 99, -99, true);
    a.advance(1 / 90);
  }
  expect(Math.abs(a.body.p.x)).toBeLessThanOrEqual(a.heroBounds().x);
  expect(Math.abs(a.body.p.y)).toBeLessThanOrEqual(a.heroBounds().y);
  expect(a.energy).toBeLessThanOrEqual(2.4);
});
test("ground cap recirculates excess snow, reclaims when lowered, and releases with shake/tilt", () => {
  const s = new GlobeSim(40, () => 0.52);
  s.setGroundLimit(50);
  for (const f of s.flakes) {
    f.p = vec(0.7, -0.985, 0);
    f.v = vec(0, -0.15, 0);
  }
  s.advance(0.04);
  expect(s.settledCount).toBe(15);
  expect(s.flakes.filter((f) => f.settled).length).toBe(15);
  expect(s.flakes.some((f) => f.p.y > 0.9)).toBe(true);
  s.setGroundLimit(10);
  expect(s.settledCount).toBe(3);
  s.stir();
  expect(s.settledCount).toBe(0);
  const z = new GlobeSim(40, () => 0.52);
  z.setGroundLimit(100);
  for (const f of z.flakes) {
    f.p = vec(0.7, -0.985, 0);
    f.v = vec(0, -0.15, 0);
  }
  z.advance(0.04);
  expect(z.settledCount).toBe(30);
  z.target = vec(0, 1, 0);
  for (let i = 0; i < 45; i++) z.advance(1 / 90);
  expect(z.settledCount).toBe(0);
});
test("zero density, max density, reduction and rebuilding keep active and deposited totals exact", () => {
  const s = new GlobeSim(10, () => 0.52);
  s.setSnowCount(5000);
  expect(s.flakes.length).toBe(1200);
  s.setSnowCount(40);
  expect(s.flakes.length).toBe(40);
  s.setGroundLimit(100);
  for (const f of s.flakes) {
    f.p = vec(0.7, -0.985, 0);
    f.v = vec(0, -0.15, 0);
  }
  s.advance(0.04);
  expect(s.settledCount).toBe(30);
  s.setSnowCount(4);
  expect(s.flakes.length).toBe(4);
  expect(s.settledCount).toBe(3);
  s.setSnowCount(0);
  expect(s.flakes.length).toBe(0);
  expect(s.settledCount).toBe(0);
});
