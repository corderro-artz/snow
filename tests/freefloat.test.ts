import { expect, test } from "vitest";
import {
  GlobeSim,
  vec,
  neutralTilt,
  defaultResponse,
  type Response,
  type V,
} from "../src/physics";
import { defaults, parsePreferences } from "../src/preferences";
const sim = (aspect = 1.8) => {
  const s = new GlobeSim(0, () => 0.62);
  s.shape = vec(0.54, 1.04, 0.42);
  s.resize(aspect);
  s.freeRoll = false;
  return s;
};
const step = (s: GlobeSim, seconds: number) => {
  for (let i = 0; i < seconds * 90; i++) s.advance(1 / 90);
};
const axis = ["x", "y", "z"] as const;
test("free floating is default and sustained input moves near every legal wall in portrait and landscape", () => {
  for (const aspect of [0.36, 0.462, 1.8, 2.17]) {
    for (const k of axis)
      for (const sign of [-1, 1]) {
        const s = sim(aspect),
          g = vec();
        g[k] = sign;
        s.setTilt(g, true);
        step(s, 4.15);
        const bound = s.heroBounds()[k];
        expect(sign * s.body.p[k]).toBeGreaterThan(bound * 0.9);
        // Release keeps its freely reached edge through the grace window, then settles home.
        s.setTilt(neutralTilt(), false);
        step(s, 0.45);
        expect(sign * s.body.p[k]).toBeGreaterThan(bound * 0.75);
        expect(s.floatPhase).toBe("free");
        const before = s.body.p[k];
        s.advance(1 / 90);
        expect(Math.abs(s.body.p[k] - before)).toBeLessThan(0.08);
        step(s, 12);
        expect(Math.abs(s.body.p.x)).toBeLessThan(0.015);
        expect(Math.abs(s.body.p.y + 0.02)).toBeLessThan(0.015);
        expect(Math.abs(s.body.p.z)).toBeLessThan(0.015);
        expect(Math.abs(s.displayPosition()[k])).toBeLessThanOrEqual(
          s.heroBounds()[k] + 1e-9,
        );
      }
  }
});
test("center orbit is an explicit smooth return, not a teleport or free-mode tether", () => {
  const s = sim(2.17);
  s.body.p.x = s.heroBounds().x * 0.8;
  const start = s.body.p.x;
  s.setMotion("center", { ...defaultResponse });
  expect(s.body.p.x).toBe(start);
  s.advance(1 / 90);
  expect(s.body.p.x).toBeGreaterThan(start * 0.99);
  step(s, 6);
  expect(Math.abs(s.body.p.x)).toBeLessThan(0.04);
  s.setMotion("free", { ...defaultResponse });
  s.body.p.x = 1.1;
  s.body.v.x = 0;
  step(s, 3);
  expect(s.body.p.x).toBeCloseTo(1.1, 2);
  step(s, 12);
  expect(Math.abs(s.body.p.x)).toBeLessThan(0.015);
});
test("drag momentum floats then returns after inactivity; touch remains gentler than desktop", () => {
  const a = sim(),
    b = sim();
  a.drag(0.9, 0.8, 0.6, 0.55, true);
  b.drag(0.9, 0.8, 0.6, 0.55, false);
  expect(a.body.v.x).toBeGreaterThan(b.body.v.x);
  a.setTilt(neutralTilt(), false);
  b.setTilt(neutralTilt(), false);
  step(a, 3);
  step(b, 3);
  expect(a.body.p.x).toBeGreaterThan(0.35);
  expect(b.body.p.x).toBeGreaterThan(0.12);
  step(a, 12);
  step(b, 12);
  expect(Math.abs(a.body.p.x)).toBeLessThan(0.015);
  expect(Math.abs(b.body.p.x)).toBeLessThan(0.015);
});
test("all four sliders independently scale their real response, with finite 0% and 200% endpoints", () => {
  const configured = (key: keyof Response, value: number) => {
    const s = new GlobeSim(12, () => 0.62);
    s.shape = vec(0.54, 1.04, 0.42);
    s.setMotion("free", { ...defaultResponse, [key]: value });
    return s;
  };
  for (const key of ["tilt", "shake", "drag", "roll"] as const) {
    const samples = [0, 50, 100, 200].map((value) => {
      const s = configured(key, value);
      if (key === "tilt") {
        s.setTilt(vec(1, 0, 0), true);
        step(s, 0.25);
      } else if (key === "shake") {
        s.stir(0.7);
      } else if (key === "drag") {
        s.drag(0.4, 0.3, 0.15, 0.12, true);
      } else {
        s.stir(0.7);
      }
      return key === "roll"
        ? s.roll.omega.length()
        : key === "tilt"
          ? Math.abs(s.body.v.x)
          : Math.hypot(s.body.v.x, s.body.v.y, s.body.v.z);
    });
    expect(samples[0]).toBeCloseTo(0, 6);
    expect(samples.every(Number.isFinite)).toBe(true);
    for (let i = 1; i < samples.length; i++)
      expect(samples[i]).toBeGreaterThan(samples[i - 1]);
  }
  const disabled = configured("drag", 0);
  const flakes = JSON.stringify(disabled.flakes);
  disabled.drag(100, 100, 100, 100, true);
  expect(JSON.stringify(disabled.flakes)).toBe(flakes);
  expect(disabled.roll.omega.length()).toBe(0);
});
test("roll and resizing keep the entire actual bounding silhouette legal during free travel", () => {
  const s = new GlobeSim(0, () => 0.62);
  s.shape = vec(0.62, 1.04, 0.44);
  for (const aspect of [0.26, 0.35, 2.17, 4]) {
    s.resize(aspect);
    for (let i = 0; i < 900; i++) {
      if (i % 20 === 0) {
        s.drag(2, -2, 1, -1, true);
        s.stir(0.8);
      }
      s.advance(1 / 90);
      const e = s.roll.halfExtents(s.shape),
        scale = s.heroSize(),
        p = s.displayPosition();
      expect(Math.abs(p.x) + scale * e.x).toBeLessThanOrEqual(aspect + 1e-7);
      expect(Math.abs(p.y) + scale * e.y).toBeLessThanOrEqual(1 + 1e-7);
      expect(Math.abs(p.z) + scale * e.z).toBeLessThanOrEqual(0.78 + 1e-7);
      expect(Number.isFinite(s.roll.q.w)).toBe(true);
    }
  }
});
test("old preference records preserve snow/theme/roll and migrate motion to free/100%; malformed input bounds", () => {
  const old = {
    snow: 350,
    ground: 15,
    freeRoll: false,
    palette: "pink",
    wallpaper: "rose",
    custom: "#99aabb",
  };
  expect(parsePreferences(old)).toMatchObject({
    ...old,
    floatMode: "free",
    response: defaultResponse,
  });
  expect(
    parsePreferences({
      ...old,
      floatMode: "center",
      response: { tilt: -20, drag: 999, shake: "100", roll: 82 },
    }),
  ).toMatchObject({
    floatMode: "center",
    response: { tilt: 0, drag: 200, shake: 100, roll: 80 },
  });
  expect(parsePreferences(null)).toEqual(defaults);
});

test("static sensor noise cannot prevent home; renewed meaningful movement cancels the spring", () => {
  const s = sim(2.17);
  s.setTilt(vec(1, 0, 0), true);
  step(s, 3.5);
  expect(s.body.p.x).toBeGreaterThan(s.heroBounds().x * 0.85);
  for (let i = 0; i < 850; i++) {
    s.setTilt(
      vec(1, 0.005 * Math.sin(i * 0.7), 0.003 * Math.cos(i * 0.6)),
      true,
    );
    s.advance(1 / 90);
  }
  expect(Math.abs(s.body.p.x)).toBeLessThan(0.03);
  s.setTilt(vec(-1, 0, 0), true);
  step(s, 3);
  expect(s.body.p.x).toBeLessThan(-s.heroBounds().x * 0.8);
  s.setTilt(neutralTilt(), false);
  for (let i = 0; i < 900 && s.floatPhase !== "returning"; i++)
    s.advance(1 / 90);
  expect(s.floatPhase).toBe("returning");
  const x = s.body.p.x;
  s.advance(1 / 90);
  expect(Math.abs(s.body.p.x - x)).toBeLessThan(0.05);
  s.setTilt(vec(1, 0, 0), true);
  s.advance(1 / 90);
  expect(s.floatPhase).toBe("free");
  step(s, 4);
  expect(s.body.p.x).toBeGreaterThan(s.heroBounds().x * 0.85);
});
test("nonresponsive inputs cannot reset the dwell, and quiet freezes every phase", () => {
  const s = sim();
  s.drag(1, 0, 0.5, 0, true);
  s.setTilt(neutralTilt(), false);
  s.setMotion("free", { tilt: 0, drag: 0, shake: 0, roll: 0 });
  for (let i = 0; i < 1200; i++) {
    s.stir(2);
    s.setTilt(vec(Math.sin(i), Math.cos(i), 0), true);
    s.advance(1 / 90);
  }
  expect(s.floatPhase).toBe("idle");
  expect(Math.abs(s.body.p.x)).toBeLessThan(0.015);
  s.quiet = true;
  const prev = JSON.stringify(s.body);
  s.advance(100);
  expect(JSON.stringify(s.body)).toBe(prev);
});

test("a held nonzero drag never enters home phase; release begins the inactivity grace", () => {
  const s = sim(2.17);
  s.drag(1, 0, 0.6, 0, true);
  step(s, 12);
  expect(s.floatPhase).toBe("free");
  expect(s.body.p.x).toBeGreaterThan(s.heroBounds().x * 0.85);
  s.setTilt(neutralTilt(), false);
  step(s, 4);
  expect(s.floatPhase).toBe("free");
  step(s, 12);
  expect(Math.abs(s.body.p.x)).toBeLessThan(0.015);
});
test("low-sensitivity deliberate tilt finishes travel before returning, with a finite allowance", () => {
  const s = sim(2.17);
  s.setMotion("free", { ...defaultResponse, tilt: 5 });
  s.setTilt(vec(1, 0, 0), true);
  step(s, 5.2);
  expect(s.floatPhase).toBe("free");
  let peak = 0;
  for (let i = 0; i < 4200; i++) {
    s.advance(1 / 90);
    peak = Math.max(peak, s.body.p.x);
  }
  expect(peak).toBeGreaterThan(s.heroBounds().x * 0.94);
  expect(s.floatPhase).toBe("idle");
  expect(Math.abs(s.body.p.x)).toBeLessThan(0.02);
});
