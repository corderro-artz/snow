import { test, expect } from "vitest";
import { GlobeSim, vec, DEFAULT_FLAKES, MAX_FLAKES } from "../src/physics";
import {
  defaults,
  parsePreferences,
  snowColors,
  SNOW_MAX,
} from "../src/preferences";
test("preferences validate bad storage, enforce limits and provide three distinct pale default colors", () => {
  expect(
    parsePreferences({
      snow: 9999,
      ground: -30,
      palette: "x",
      custom: "url()",
      wallpaper: "x",
    }),
  ).toEqual({ ...defaults, snow: 2400, ground: 0 });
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
  expect(s.flakes.length).toBe(2400);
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

test("new density is shared and stored choices remain explicit", () => {
  expect(defaults.snow).toBe(1000);
  expect(DEFAULT_FLAKES).toBe(defaults.snow);
  expect(new GlobeSim().flakes.length).toBe(DEFAULT_FLAKES);
  expect(MAX_FLAKES).toBe(2400);
  expect(SNOW_MAX).toBe(MAX_FLAKES);
  for (const snow of [0, 50, 600, 1200, 2350, 2400]) {
    expect(parsePreferences({ snow }).snow).toBe(snow);
  }
  expect(parsePreferences(null).snow).toBe(defaults.snow);
  expect(parsePreferences({ snow: NaN }).snow).toBe(defaults.snow);
  expect(parsePreferences({ snow: Infinity }).snow).toBe(defaults.snow);
  expect(parsePreferences({ snow: -50 }).snow).toBe(0);
  expect(parsePreferences({ snow: 2550 }).snow).toBe(SNOW_MAX);
  expect(parsePreferences({ snow: 2327 }).snow).toBe(2350);
});

test("max snow retains exact particle and pile totals with all four toys during tilt, drag and resize", () => {
  let seed = 7869;
  const s = new GlobeSim(MAX_FLAKES, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  });
  s.resize(390 / 844);
  s.setGroundLimit(100);
  s.goodies.add("hot-coffee", vec(0.112, 0.156, 0.1), s.aspect);
  s.goodies.add("iced-coffee", vec(0.112, 0.184, 0.1), s.aspect);
  s.goodies.add("wool-ball", vec(0.16, 0.12, 0.116), s.aspect);
  s.goodies.add("almond-bar", vec(0.2, 0.068, 0.044), s.aspect);
  // Saturate the ground with individually packed grains, then shake and invert.
  for (const f of s.flakes) {
    f.p.y = -0.984;
    f.v.y = -0.18;
  }
  s.advance(0.04);
  expect(s.settledCount).toBeGreaterThan(0);
  expect(s.groundCapacity).toBe(1800);
  s.stir(3);
  expect(s.settledCount).toBe(0);
  s.setTilt(vec(0, 1, 0), true);
  for (let i = 0; i < 180; ++i) {
    if (i % 45 === 0) s.drag(0.7, -0.3, 0.5, -0.2, false);
    if (i % 45 === 7) s.setTilt(vec(0.7, 0.5, -0.3), true);
    if (i === 75) s.resize(844 / 390);
    s.advance(1 / 60);
  }
  expect(s.flakes).toHaveLength(MAX_FLAKES);
  expect(s.flakes.filter((f) => f.glitter)).toHaveLength(MAX_FLAKES / 4);
  expect(s.flakes.filter((f) => f.settled)).toHaveLength(s.settledCount);
  expect(s.settledCount).toBeLessThanOrEqual(s.groundCapacity);
  expect(s.goodies.bodies).toHaveLength(4);
  for (const f of s.flakes) {
    expect(Number.isFinite(f.p.x + f.p.y + f.p.z + f.v.x + f.v.y + f.v.z)).toBe(
      true,
    );
    expect(Math.abs(f.p.x)).toBeLessThanOrEqual(s.aspect);
    expect(Math.abs(f.p.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(f.p.z)).toBeLessThanOrEqual(0.45);
  }
  s.setSnowCount(600);
  expect(s.flakes).toHaveLength(600);
  expect(s.groundCapacity).toBe(450);
  expect(s.flakes.filter((f) => f.settled)).toHaveLength(s.settledCount);
  expect(s.goodies.bodies).toHaveLength(4);
});
