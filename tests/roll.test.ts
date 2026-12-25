import { test, expect } from "vitest";
import { GlobeSim, vec } from "../src/physics";
import { FreeRoll } from "../src/roll";
test("free-roll impulses integrate across every axis, decay without a snap, and recover to front", () => {
  const s = new GlobeSim(0, () => 0.63);
  s.stir(2);
  let angle = 0,
    max = 0,
    previous = s.roll.q.clone();
  for (let i = 0; i < 900; i++) {
    s.advance(1 / 90);
    const q = s.roll.q;
    angle += previous.angleTo(q);
    previous = q.clone();
    max = Math.max(max, s.roll.omega.length());
    expect(Math.abs(q.length() - 1)).toBeLessThan(1e-9);
  }
  expect(max).toBeGreaterThan(3);
  expect(max).toBeLessThanOrEqual(11.5001);
  expect(angle).toBeGreaterThan(Math.PI);
  expect(s.roll.resting).toBe(true);
});
test("tilt, drag and wall contacts rotate; static gravity and disabled roll don't pump angular energy", () => {
  const s = new GlobeSim(0, () => 0.5);
  s.target = vec(1, 0, 0);
  s.advance(0.07);
  expect(s.roll.omega.length()).toBeGreaterThan(1);
  s.drag(1, -1, 0.3, -0.4, true);
  s.advance(0.07);
  expect(s.roll.omega.length()).toBeGreaterThan(3);
  s.freeRoll = false;
  for (let i = 0; i < 900; i++) {
    s.stir(1);
    s.advance(1 / 90);
  }
  expect(s.roll.resting).toBe(true);
});
test("rotated world-space bounds fit at the lowest supported portrait and landscape ratio", () => {
  const s = new GlobeSim(0, () => 0.63);
  s.shape = vec(0.62, 1.04, 0.42);
  for (const aspect of [0.25, 0.462, 1, 2.17]) {
    s.resize(aspect);
    for (let i = 0; i < 1200; i++) {
      if (i % 20 === 0) s.drag(50, -50, 99, -99, true);
      s.advance(1 / 90);
      const e = s.roll.halfExtents(s.shape);
      const sc = s.heroSize();
      expect(Math.abs(s.body.p.x) + sc * e.x).toBeLessThanOrEqual(
        aspect + 1e-7,
      );
      expect(Math.abs(s.body.p.y) + sc * e.y).toBeLessThanOrEqual(1 + 1e-7);
      expect(Math.abs(s.body.p.z) + sc * e.z).toBeLessThanOrEqual(0.78 + 1e-7);
      expect(Number.isFinite(sc)).toBe(true);
    }
  }
});
test("identical fixed-time dynamics at 45 and 90 steps, including nudges", () => {
  const a = new GlobeSim(0, () => 0.6),
    b = new GlobeSim(0, () => 0.6);
  a.stir(2);
  b.stir(2);
  for (let i = 0; i < 360; i++) a.advance(1 / 90);
  for (let i = 0; i < 180; i++) b.advance(1 / 45);
  expect(a.roll.q.angleTo(b.roll.q)).toBeLessThan(1e-6);
  expect(a.body.p.x).toBeCloseTo(b.body.p.x, 8);
});

test("flake contact rotates with the model instead of its old upright axis", () => {
  const s = new GlobeSim(1, () => 0.6);
  s.shape = vec(0.45, 1, 0.4);
  s.body.p = vec();
  s.body.v = vec();
  s.target = vec();
  s.gravity = vec();
  const f = s.flakes[0];
  f.p = vec(0.25, 0, 0);
  f.v = vec();
  s.roll.q.set(0, 0, Math.SQRT1_2, Math.SQRT1_2);
  s.step(1e-7);
  expect(f.p.x).toBeGreaterThan(0.3);
});

test("small consecutive phone rotation samples accumulate instead of being lost as jitter", () => {
  const r = new FreeRoll(),
    initial = { x: 0, y: -0.72, z: -0.65 };
  r.observeGravity(initial, true);
  for (let i = 0; i < 100; i++) {
    const a = i * 0.006;
    r.observeGravity(vec(0.72 * Math.sin(a), -0.72 * Math.cos(a), -0.65), true);
    r.step(1 / 60, true);
  }
  expect(r.omega.length()).toBeGreaterThan(0.3);
  expect(1 - Math.abs(r.q.w)).toBeGreaterThan(0.03);
});
