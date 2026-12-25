import { describe, expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import { GoodieWorld, goodieIds } from "../src/goodie-physics";
import { GlobeSim, defaultResponse, vec } from "../src/physics";
const sizes = [
  vec(0.125, 0.165, 0.125),
  vec(0.12, 0.19, 0.12),
  vec(0.165, 0.11, 0.11),
  vec(0.2, 0.075, 0.04),
];
const none = vec(0, 0, 0),
  far = vec(100, 100, 100),
  identity = new Quaternion(),
  still = new Vector3();
function run(
  w: GoodieWorld,
  n = 1,
  aspect = 1,
  g = none,
  center = far,
  heroV = none,
) {
  for (let i = 0; i < n; i++)
    w.step(
      1 / 90,
      i / 90,
      aspect,
      g,
      none,
      0,
      center,
      heroV,
      identity,
      still,
      vec(0.45, 1, 0.23),
      0.95,
    );
}
function seed(s = 709) {
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
describe("the floating box of goodies", () => {
  it("has four independently toggleable slots and a different fresh drop after removal", () => {
    const w = new GoodieWorld();
    const a = w.add("hot-coffee", sizes[0]);
    expect(w.add("hot-coffee", sizes[0])).toBe(a);
    goodieIds.forEach((id, i) => w.add(id, sizes[i]));
    expect(w.bodies).toHaveLength(4);
    expect(w.remove("hot-coffee")).toBe(true);
    expect(w.remove("hot-coffee")).toBe(false);
    expect(w.get("iced-coffee")).toBeDefined();
    expect(w.get("hot-coffee")).toBeUndefined();
    const next = w.add("hot-coffee", sizes[0]);
    expect(next).not.toBe(a);
    expect(next.q.w).toBe(1);
    expect(next.phase).not.toBe(a.phase);
    w.clear();
    expect(w.bodies).toHaveLength(0);
  });
  it("bounds arbitrary rotating silhouettes even during high-speed collisions and portrait resize", () => {
    const s = new GlobeSim(0, seed());
    const values = [1.7, 0.44, 0.71, 0.21, 2.35, 0.08, 1.3];
    goodieIds.forEach((id, i) => s.goodies.add(id, sizes[i]));
    for (const aspect of values) {
      s.resize(aspect);
      s.stir(3.8);
      s.setTilt(vec(-0.96, 0.8, 0.7), true);
      for (let i = 0; i < 180; i++) {
        if (i % 16 === 0) s.drag(0.8, 0.7, 0.65, 0.55, true);
        s.advance(1 / 90);
        for (const b of s.goodies.bodies) {
          expect(
            Number.isFinite(
              b.p.lengthSq() + b.q.lengthSq() + b.omega.lengthSq(),
            ),
          ).toBe(true);
          expect(Math.abs(b.p.x) + b.extent.x).toBeLessThanOrEqual(
            aspect - 0.012 + 1e-7,
          );
          expect(Math.abs(b.p.y) + b.extent.y).toBeLessThanOrEqual(0.9830001);
          expect(Math.abs(b.p.z) + b.extent.z).toBeLessThanOrEqual(0.7500001);
          expect(b.q.length()).toBeCloseTo(1, 8);
        }
      }
    }
    expect(s.goodies.bodies.reduce((n, b) => n + b.walls, 0)).toBeGreaterThan(
      3,
    );
  });
  it("exchanges momentum between bodies in an off-center collision without tunneling", () => {
    const w = new GoodieWorld();
    const a = w.add("almond-bar", sizes[3]),
      b = w.add("wool-ball", sizes[2]);
    a.p.set(-0.52, 0.04, 0.02);
    b.p.set(0.03, 0, 0);
    a.v.set(2.7, 0, 0);
    a.omega.set(0, 0, 0);
    b.v.set(0, 0, 0);
    b.omega.set(0, 0, 0);
    run(w, 25);
    expect(a.bumps).toBeGreaterThan(0);
    expect(b.bumps).toBeGreaterThan(0);
    expect(b.v.x).toBeGreaterThan(0.4);
    expect(b.omega.length()).toBeGreaterThan(0.1);
    expect(a.p.x).toBeLessThan(b.p.x);
  });
  it("all six walls reflect fast incoming bodies and transfer glancing spin", () => {
    for (const k of ["x", "y", "z"] as const)
      for (const side of [-1, 1]) {
        const w = new GoodieWorld(),
          b = w.add("iced-coffee", sizes[1]);
        b.p.set(0, 0, 0);
        b.v.set(0.5, 0.5, 0.5);
        const limit =
          (k === "x" ? 0.988 : k === "y" ? 0.983 : 0.75) - b.extent[k];
        b.p[k] = side * (limit - 0.01);
        b.v[k] = side * 2;
        b.omega.set(0, 0, 0);
        run(w);
        expect(b.v[k] * side).toBeLessThan(0);
        expect(b.walls).toBeGreaterThan(0);
        expect(b.omega.length()).toBeGreaterThan(0.1);
      }
  });
  it("bounces off Ashley and returns a finite opposite impulse, with no fixed-position tether changes", () => {
    const w = new GoodieWorld(),
      b = w.add("wool-ball", sizes[2]);
    b.p.set(-0.36, 0.18, 0.03);
    b.v.set(1.8, 0, 0);
    b.omega.set(0, 0, 0);
    let impulse = 0;
    for (let i = 0; i < 14; i++) {
      run(w, 1, 1, none, none);
      impulse += w.reaction.x;
    }
    expect(b.heroBumps).toBeGreaterThan(0);
    expect(b.v.x).toBeLessThan(0);
    expect(impulse).toBeGreaterThan(0);
    expect(impulse).toBeLessThan(0.5);
  });
  it("damps and rests on glass without permanent contact chatter", () => {
    const w = new GoodieWorld(),
      b = w.add("hot-coffee", sizes[0]);
    b.p.set(0.65, -0.5, 0);
    b.v.set(0, -0.25, 0);
    run(w, 1800, 1, vec(0, -1, 0));
    const p = b.p.clone(),
      omega = b.omega.length(),
      hits = b.walls;
    run(w, 90, 1, vec(0, -1, 0));
    expect(b.p.distanceTo(p)).toBeLessThan(0.001);
    expect(omega).toBeLessThan(0.01);
    expect(b.walls).toBe(hits);
  });
  it("responds deterministically to the existing shake/drag/tilt controls with four different masses", () => {
    const s1 = new GlobeSim(32, seed()),
      s2 = new GlobeSim(32, seed());
    for (const s of [s1, s2]) {
      s.resize(0.57);
      goodieIds.forEach((id, i) => s.goodies.add(id, sizes[i], s.aspect));
      for (let i = 0; i < 430; i++) {
        if (i === 10) s.drag(-0.4, 0.25, -0.3, 0.18, true);
        if (i === 70) s.stir(1.4);
        if (i === 100) s.setTilt(vec(0.85, -0.2, -0.5), true);
        s.advance(1 / 90);
      }
    }
    for (let i = 0; i < 4; i++) {
      const a = s1.goodies.bodies[i],
        b = s2.goodies.bodies[i];
      expect(a.p.distanceTo(b.p)).toBe(0);
      expect(a.q.angleTo(b.q)).toBeLessThan(1e-7);
      expect(a.p.x).toBeGreaterThan(-0.18);
      expect(Math.abs(a.q.w)).toBeLessThan(0.9999);
    }
  });
  it("maintains existing figure trajectory exactly with an empty goodies box and no stale bodies after removing", () => {
    const a = new GlobeSim(50, seed()),
      b = new GlobeSim(50, seed());
    b.goodies.add("hot-coffee", sizes[0]);
    b.goodies.remove("hot-coffee");
    for (const s of [a, b]) {
      s.stir(0.8);
      for (let n = 0; n < 360; n++) s.advance(1 / 90);
    }
    expect(a.body).toEqual(b.body);
    expect(a.flakes).toEqual(b.flakes);
  });
  it("allows a local tap without changing the existing wardrobe and suppresses automatic movement in quiet mode", () => {
    const s = new GlobeSim(0),
      b = s.goodies.add("almond-bar", sizes[3]),
      v = b.v.clone();
    expect(s.goodies.nudge(b.id, 0, 0, 0)).toBe(false);
    expect(b.v.equals(v)).toBe(true);
    expect(s.goodies.nudge(b.id, 0.85, 0.65)).toBe(true);
    expect(b.v.x).toBeGreaterThan(0.4);
    expect(b.v.y).toBeGreaterThan(v.y);
    expect(s.goodies.nudge("wool-ball")).toBe(false);
    s.quiet = true;
    const p = b.p.clone();
    s.advance(0.08);
    expect(b.p.equals(p)).toBe(true);
  });
  it("deflects only airborne flakes that actually reach the rotated body", () => {
    const w = new GoodieWorld(),
      b = w.add("hot-coffee", sizes[0]);
    b.p.set(0.6, 0, 0);
    b.v.set(0.2, 0, 0);
    const inside = { p: vec(0.61, 0.01, 0), v: vec(-0.4, 0, 0) },
      farFlake = { p: vec(-0.8, 0.7, 0), v: vec(0, -0.15, 0) };
    const original = { ...farFlake.p };
    w.deflectFlake(inside);
    w.deflectFlake(farFlake);
    expect(
      Math.hypot(inside.p.x - 0.6, inside.p.y, inside.p.z),
    ).toBeGreaterThan(0.11);
    expect(inside.v.x).toBeGreaterThan(-0.4);
    expect(farFlake.p).toEqual(original);
  });
  it("retains existing optional center orbit and graceful idle home after all four toys and strong impulses", () => {
    const s = new GlobeSim(0, seed());
    goodieIds.forEach((id, i) => s.goodies.add(id, sizes[i]));
    s.drag(0.9, -0.52, 0.42, -0.22, true);
    s.stir(1.5);
    s.setTilt(vec(0, -0.72, -0.65));
    for (let i = 0; i < 3000; i++) s.advance(1 / 90);
    expect(s.floatPhase).toBe("idle");
    expect(Math.hypot(s.body.p.x, s.body.p.y + 0.02, s.body.p.z)).toBeLessThan(
      0.01,
    );
    s.setMotion("center", { ...defaultResponse });
    s.setTilt(vec(1, -0.2, -0.1), true);
    for (let i = 0; i < 460; i++) s.advance(1 / 90);
    expect(s.floatMode).toBe("center");
    expect(Math.abs(s.body.p.x)).toBeLessThan(0.3);
  });
});
describe("the still, reduced-motion goodies tray", () => {
  function visible(s: GlobeSim) {
    const b = s.goodies.bodies;
    for (let i = 0; i < b.length; i++) {
      const a = b[i];
      expect(Math.abs(a.p.x) + a.extent.x).toBeLessThanOrEqual(
        s.aspect + 0.000001,
      );
      expect(Math.abs(a.p.y) + a.extent.y).toBeLessThanOrEqual(0.984);
      for (let j = 0; j < i; j++) {
        const c = b[j];
        expect(
          Math.abs(a.p.x - c.p.x) > a.extent.x + c.extent.x ||
            Math.abs(a.p.y - c.p.y) > a.extent.y + c.extent.y,
        ).toBe(true);
      }
    }
  }
  it("parks four screen-readable toys around the centered avatar on first drop and resize", () => {
    const s = new GlobeSim(0);
    s.quiet = true;
    s.shape = vec(0.5, 1, 0.28);
    s.resize(390 / 844);
    goodieIds.forEach((id, i) => s.goodies.add(id, sizes[i], s.aspect));
    for (const a of [390 / 844, 320 / 844, 1.5, 844 / 390, 0.12, 0.05]) {
      s.resize(a);
      visible(s);
      for (const b of s.goodies.bodies) {
        expect(
          Math.abs(b.p.x) > b.extent.x + 0.27 * s.heroSize() ||
            Math.abs(b.p.y + 0.02) > b.extent.y + 0.505 * s.heroSize(),
        ).toBe(true);
      }
    }
  });
  it("rearranges after switching to quiet in motion and returns to full authored scale on release", () => {
    const s = new GlobeSim(0);
    s.resize(0.43);
    goodieIds.forEach((id, i) => s.goodies.add(id, sizes[i]));
    s.body.p = vec(0.015, 0.38, 0.12);
    for (const b of s.goodies.bodies) b.p.set(0, 0, 0);
    s.quiet = true;
    s.resize(0.43);
    visible(s);
    const before = s.goodies.bodies.map((b) => b.p.clone());
    for (let n = 0; n < 50; n++) s.advance(1 / 60);
    expect(s.goodies.bodies.every((b, i) => b.p.equals(before[i]))).toBe(true);
    s.quiet = false;
    expect(s.goodies.bodies.every((b) => b.scale === 1)).toBe(true);
    s.stir(2);
    s.advance(0.08);
    expect(s.goodies.bodies.every((b, i) => !b.p.equals(before[i]))).toBe(true);
  });
});
