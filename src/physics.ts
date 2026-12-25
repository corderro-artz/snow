import { GoodieWorld } from "./goodie-physics";
import { SnowBed } from "./snow-bed";
import { FreeRoll } from "./roll";
import { Vector3, Quaternion } from "three";
export type V = { x: number; y: number; z: number };
export const vec = (x = 0, y = 0, z = 0): V => ({ x, y, z });
export const clamp = (x: number, a: number, b: number) =>
  Math.max(a, Math.min(x, b));
export const finite = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);
export function screenSpace(v: V, degrees: number): V {
  const a = (degrees * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return vec(c * v.x - s * v.y, s * v.x + c * v.y, v.z);
}
export function tilt(beta: number, gamma: number, screenAngle = 0): V {
  const b = (beta * Math.PI) / 180,
    g = (gamma * Math.PI) / 180;
  return screenSpace(
    vec(Math.cos(b) * Math.sin(g), -Math.sin(b), -Math.cos(b) * Math.cos(g)),
    screenAngle,
  );
}
export function easeVec(out: V, to: V, t: number) {
  out.x += (to.x - out.x) * t;
  out.y += (to.y - out.y) * t;
  out.z += (to.z - out.z) * t;
}
export type Body = { p: V; v: V };
export type Limits = V;
export function confine(body: Body, l: Limits, bounce: number) {
  // Direct component access keeps the per-flake boundary test monomorphic.
  const { p, v } = body;
  if (Math.abs(p.x) > l.x) {
    const sign = Math.sign(p.x);
    p.x = sign * l.x;
    if (sign * v.x > 0) v.x *= -bounce;
  }
  if (Math.abs(p.y) > l.y) {
    const sign = Math.sign(p.y);
    p.y = sign * l.y;
    if (sign * v.y > 0) v.y *= -bounce;
  }
  if (Math.abs(p.z) > l.z) {
    const sign = Math.sign(p.z);
    p.z = sign * l.z;
    if (sign * v.z > 0) v.z *= -bounce;
  }
}
/** Cheap model contact: an inscribed ellipsoid deflects nearby flakes without a mesh raycast. */
export function repel(body: Body, center: V, radii: V) {
  const x = (body.p.x - center.x) / radii.x,
    y = (body.p.y - center.y) / radii.y,
    z = (body.p.z - center.z) / radii.z;
  const d2 = x * x + y * y + z * z;
  if (d2 >= 1) return;
  const q = d2 > 1e-12 ? 1 / Math.sqrt(d2) : 0;
  const nx = q ? x * q : 0,
    ny = q ? y * q : 1,
    nz = q ? z * q : 0;
  body.p.x = center.x + nx * radii.x;
  body.p.y = center.y + ny * radii.y;
  body.p.z = center.z + nz * radii.z;
  let ax = nx / radii.x,
    ay = ny / radii.y,
    az = nz / radii.z;
  const len = Math.hypot(ax, ay, az);
  ax /= len;
  ay /= len;
  az /= len;
  const inward = body.v.x * ax + body.v.y * ay + body.v.z * az;
  if (inward < 0) {
    body.v.x -= inward * ax * 1.08;
    body.v.y -= inward * ay * 1.08;
    body.v.z -= inward * az * 1.08;
  }
}
export type Flake = Body & {
  seed: number;
  weight: number;
  glitter: boolean;
  settled?: boolean;
  restX?: number;
  restY?: number;
  restZ?: number;
};
export const DEFAULT_FLAKES = 1000;
export const MAX_FLAKES = 2400;
export type FloatMode = "free" | "center";
export type FloatPhase = "idle" | "free" | "settling" | "returning";
export const FREE_GRACE = 5;
const MAX_ACTIVE = 8;
export type Response = {
  tilt: number;
  shake: number;
  drag: number;
  roll: number;
};
export const neutralTilt = () => vec(0, -0.72, -0.65);
export const defaultResponse: Readonly<Response> = Object.freeze({
  tilt: 100,
  shake: 100,
  drag: 100,
  roll: 100,
});
export const responseValue = (v: unknown) =>
  finite(v) ? Math.round(clamp(v, 0, 200) / 5) * 5 : 100;
const isNeutral = (v: V) => Math.hypot(v.x, v.y + 0.72, v.z + 0.65) < 0.0001;
export class GlobeSim {
  readonly body: Body = { p: vec(0, -0.02, 0), v: vec() };
  readonly roll = new FreeRoll();
  readonly goodies = new GoodieWorld();
  freeRoll = true;
  floatMode: FloatMode = "free";
  floatPhase: FloatPhase = "idle";
  private lastActivity = -Infinity;
  private settleSince = 0;
  private activityAnchor = neutralTilt();
  private markActivity() {
    if (this.floatMode === "free" && !this.quiet) {
      this.lastActivity = this.t;
      this.floatPhase = "free";
    }
  }
  /** A deliberately held direction can finish slow travel before the idle dwell.
   * Bound the allowance by the whole chamber traverse at this gain; tiny noise
   * cannot extend it, and reaching the wall always permits the idle sequence. */
  private directedTravelPending(active: boolean, elapsed: number) {
    if (!active || this.pointerActive || this.response.tilt <= 0) return false;
    const g = this.target,
      b = this.heroBounds(),
      p = this.body.p;
    const strongest = Math.max(Math.abs(g.x), Math.abs(g.y), Math.abs(g.z));
    if (strongest < 0.15) return false;
    const gain = this.response.tilt / 100;
    const acceleration = vec(
      1.85 * Math.max(0.45, Math.min(7, this.aspect)),
      1.75,
      0.66,
    );
    for (const k of ["x", "y", "z"] as const) {
      if (Math.abs(g[k]) < Math.max(0.12, strongest * 0.35) || b[k] < 0.025)
        continue;
      const estimate = Math.max(
        0.005,
        (Math.abs(g[k]) * gain * acceleration[k]) / 1.42,
      );
      const budget = Math.min(
        90,
        Math.max(MAX_ACTIVE, (2 * b[k]) / estimate + 3),
      );
      if (elapsed < budget && Math.sign(g[k]) * p[k] < 0.94 * b[k]) return true;
    }
    return false;
  }
  private manageFloatPhase(active: boolean) {
    if (this.floatMode !== "free") return;
    if (this.pointerActive && this.response.drag > 0) {
      this.markActivity();
      return;
    }
    const tiltGain = this.response.tilt / 100;
    if (!this.pointerActive && active && tiltGain > 0) {
      const a = this.activityAnchor,
        g = this.target;
      // Compare against the last meaningful orientation, not every noisy sensor sample.
      if (Math.hypot(g.x - a.x, g.y - a.y, g.z - a.z) > 0.085) {
        this.activityAnchor = { ...g };
        this.markActivity();
      }
    }
    const speed = Math.hypot(this.body.v.x, this.body.v.y, this.body.v.z),
      elapsed = this.t - this.lastActivity;
    if (
      this.floatPhase === "free" &&
      elapsed >= FREE_GRACE &&
      !this.directedTravelPending(active, elapsed) &&
      (speed < 0.19 || elapsed >= MAX_ACTIVE)
    ) {
      this.floatPhase = "settling";
      this.settleSince = this.t;
    }
    if (
      this.floatPhase === "settling" &&
      ((speed < 0.09 && this.t - this.settleSince > 0.45) ||
        this.t - this.settleSince > 1.7)
    )
      this.floatPhase = "returning";
    if (
      this.floatPhase === "returning" &&
      Math.hypot(this.body.p.x, this.body.p.y + 0.02, this.body.p.z) < 0.004 &&
      speed < 0.006
    )
      this.floatPhase = "idle";
  }
  response: Response = { ...defaultResponse };
  private pointerActive = false;
  private actualTilt = false;
  private drive = vec();
  private bob = vec();
  setMotion(mode: FloatMode, response: Response) {
    const previousMode = this.floatMode;
    this.floatMode = mode === "center" ? "center" : "free";
    if (previousMode !== this.floatMode && this.floatMode === "free")
      this.markActivity();
    this.response = {
      tilt: responseValue(response.tilt),
      shake: responseValue(response.shake),
      drag: responseValue(response.drag),
      roll: responseValue(response.roll),
    };
  }
  setTilt(target: V, actual = false) {
    const fromPointer = this.pointerActive;
    if (fromPointer && this.response.drag > 0) this.markActivity();
    this.pointerActive = false;
    this.actualTilt = actual;
    if ([target.x, target.y, target.z].every(finite))
      this.target = vec(
        clamp(target.x, -2, 2),
        clamp(target.y, -2, 2),
        clamp(target.z, -2, 2),
      );
    if (fromPointer || !actual) this.roll.observeGravity(this.target, false);
    if (!actual) this.activityAnchor = neutralTilt();
  }
  /** Small local bob while drifting or returning; never pushes the actual center of mass. */
  displayPosition() {
    const p = this.body.p,
      l = this.heroBounds();
    // Local ripple tapers near fast motion and stays within the exact rotated shell.
    const amp = this.quiet
      ? 0
      : 0.015 /
        (1 + Math.hypot(this.body.v.x, this.body.v.y, this.body.v.z) * 5);
    this.bob.x = clamp(p.x + amp * 0.35 * Math.sin(this.t * 1.41), -l.x, l.x);
    this.bob.y = clamp(p.y + amp * Math.sin(this.t * 1.8), -l.y, l.y);
    this.bob.z = clamp(p.z + amp * 0.25 * Math.sin(this.t * 1.1), -l.z, l.z);
    return this.bob;
  }
  private angular(x: number, y: number, z: number, hold: number) {
    const r = this.response.roll / 100;
    if (this.freeRoll && r > 0) this.roll.kick(x * r, y * r, z * r, hold);
  }
  private lastImpact = -10;
  private inverse = new Quaternion();
  private localFlake = { p: new Vector3(), v: new Vector3() };
  private origin = vec();
  /** Keep the particle contact proxy in model-local coordinates as the figure rolls. */
  private repelRolling(f: Body, center: V, shell: V, extent: number) {
    const x = f.p.x - center.x,
      y = f.p.y - center.y,
      z = f.p.z - center.z;
    if (x * x + y * y + z * z >= extent * extent) return;
    const a = this.localFlake;
    a.p.set(x, y, z).applyQuaternion(this.inverse);
    if (
      (a.p.x / shell.x) ** 2 +
        (a.p.y / shell.y) ** 2 +
        (a.p.z / shell.z) ** 2 >=
      1
    )
      return;
    a.v.set(f.v.x, f.v.y, f.v.z).applyQuaternion(this.inverse);
    repel(a, this.origin, shell);
    a.p.applyQuaternion(this.roll.q);
    a.v.applyQuaternion(this.roll.q);
    f.p.x = center.x + a.p.x;
    f.p.y = center.y + a.p.y;
    f.p.z = center.z + a.p.z;
    f.v.x = a.v.x;
    f.v.y = a.v.y;
    f.v.z = a.v.z;
  }
  gravity = vec(0, -0.72, -0.65);
  target = vec(0, -0.72, -0.65);
  energy = 0;
  t = 0;
  accumulator = 0;
  aspect = 1;
  flakes: Flake[] = [];
  private reduced = false;
  get quiet() {
    return this.reduced;
  }
  set quiet(value: boolean) {
    this.reduced = value;
    this.syncStaticGoodies();
  }
  private syncStaticGoodies() {
    const size = this.heroSize();
    // Quiet renderer uses a fixed shallow three-quarter view, with no moving fitting overlay.
    this.goodies.staticLayout(
      this.reduced,
      this.aspect,
      this.body.p,
      (this.shape.x + 0.11 * this.shape.z) * size * 0.5,
      (this.shape.y + 0.025 * this.shape.z) * size * 0.5,
    );
  }
  shape = vec(1, 1, 0.65);
  random: () => number;
  groundLimit = 45;
  private bed = new SnowBed<Flake>();
  get settledCount() {
    return this.bed.count;
  }
  private bedClock = 0;
  private current = vec();
  constructor(count = DEFAULT_FLAKES, rng = Math.random) {
    this.random = rng;
    this.setSnowCount(count);
  }
  private makeFlake(i: number) {
    const r = this.random;
    return {
      p: vec((r() * 2 - 1) * this.aspect, r() * 2 - 1, (r() - 0.5) * 0.8),
      v: vec(),
      seed: r() * 6.28,
      weight: 0.07 + r() * 0.16,
      glitter: i % 4 === 0,
      settled: false,
    };
  }
  setSnowCount(count: number) {
    const n = finite(count)
      ? Math.round(clamp(count, 0, MAX_FLAKES))
      : this.flakes.length;
    if (n < this.flakes.length) {
      this.flakes.length = n;
      this.rebuildPile();
    } else
      while (this.flakes.length < n)
        this.flakes.push(this.makeFlake(this.flakes.length));
  }
  get groundCapacity() {
    return Math.floor(
      ((this.flakes.length - Math.ceil(this.flakes.length / 4)) *
        this.groundLimit) /
        100,
    );
  }
  setGroundLimit(percent: number) {
    if (!finite(percent)) return;
    const next = clamp(percent, 0, 100);
    if (this.groundLimit !== next) {
      this.groundLimit = next;
      this.rebuildPile();
    }
  }
  private recycle(f: Flake) {
    f.settled = false;
    f.p = vec(
      (this.random() * 2 - 1) * (this.aspect - 0.008),
      0.982,
      (this.random() - 0.5) * 0.86,
    );
    f.v = vec(0, -0.07, 0);
  }
  private rebuildPile() {
    this.bed.reset(this.aspect);
    const capacity = this.groundCapacity;
    for (const f of this.flakes) {
      if (!f.settled) continue;
      f.settled = false;
      if (this.settledCount < capacity) this.bed.deposit(f);
      else this.recycle(f);
    }
  }
  resize(aspect: number) {
    if (!finite(aspect) || aspect <= 0) return;
    const next = clamp(aspect, 0.05, 20);
    if (next !== this.aspect) {
      for (const f of this.flakes) f.p.x *= next / this.aspect;
      this.body.p.x *= next / this.aspect;
      this.goodies.resize(this.aspect, next);
      this.aspect = next;
      this.rebuildPile();
    }
    confine(this.body, this.heroBounds(), 0);
    if (this.quiet) this.syncStaticGoodies();
  }
  /** Preserve the familiar upright size; yield only as much as necessary while rolling in narrow devices. */
  heroSize() {
    const half = this.roll.halfExtents(this.shape);
    const upright = this.shape.x * 0.96 + this.shape.z * 0.32;
    return Math.min(
      0.95,
      (this.aspect * 1.43) / Math.max(0.35, upright),
      (this.aspect - 0.025) / Math.max(0.025, half.x),
      0.925 / Math.max(0.05, half.y),
      0.745 / Math.max(0.05, half.z),
    );
  }
  heroBounds() {
    const half = this.roll.halfExtents(this.shape),
      s = this.heroSize();
    return vec(
      Math.max(0, this.aspect - 0.02 - s * half.x),
      Math.max(0, 0.96 - s * half.y),
      Math.max(0, 0.77 - s * half.z),
    );
  }
  stir(strength = 1) {
    if (this.quiet) return;
    if (!finite(strength)) return;
    strength = clamp((strength * this.response.shake) / 100, 0, 3.8);
    if (strength <= 0) return;
    this.goodies.stir(strength, this.t);
    this.markActivity();
    // Small shakes peel loose grains from the top; a vigorous shake can
    // lift the whole bed, with packed grains yielding after the surface.
    this.bed.erode(
      Math.max(4, this.settledCount * Math.min(1, strength * 0.52)),
      this.gravity.x * 0.12,
      this.gravity.z * 0.045,
      0.18 + strength * 0.13,
    );
    this.energy = clamp(this.energy + strength, 0, 2.4);
    for (const f of this.flakes) {
      if (f.settled) continue;
      f.v.x += (this.random() - 0.5) * 0.5 * strength;
      f.v.y += (this.random() - 0.35) * 0.54 * strength;
      f.v.z += (this.random() - 0.5) * 0.32 * strength;
    }
    const phase = this.t * 1.9 + this.random() * 6.28;
    if (this.floatMode === "free") {
      // A kick in the liquid causes translation, not only rotation around an origin.
      const push = 0.64 * strength;
      this.body.v.x +=
        Math.cos(phase) * push * Math.max(0.5, Math.min(2, this.aspect));
      this.body.v.y += Math.sin(phase) * push;
      this.body.v.z += Math.sin(phase * 0.7) * push * 0.3;
    } else {
      this.body.v.x += (this.random() - 0.5) * 0.22 * strength;
      this.body.v.y += 0.1 * strength;
    }
    if (this.freeRoll && strength > 0) {
      const ax = 1.15 + Math.sin(phase),
        ay = 1.25 + Math.cos(phase),
        az = 1.1 + Math.sin(phase + 1.4);
      const factor = (4.8 * strength) / Math.hypot(ax, ay, az);
      this.angular(ax * factor, ay * factor, az * factor, 1.45);
    }
  }
  /** Pointer travel in chamber-relative units, not event-rate dependent. Desktop throws the liquid more strongly. */
  drag(dx: number, dy: number, sx: number, sy: number, desktop: boolean) {
    if (this.quiet) return;
    if (![dx, dy, sx, sy].every(finite)) return;
    this.pointerActive = true;
    const response = this.response.drag / 100;
    if (response === 0) {
      this.target = neutralTilt();
      return;
    }
    const power = desktop ? 1.65 : 1;
    this.target = vec(
      clamp(
        dx * (desktop ? 1.8 : 1) * response,
        -power * response,
        power * response,
      ),
      clamp(
        dy * (desktop ? 1.8 : 1) * response,
        -power * response,
        power * response,
      ),
      -0.65 + 0.4 * response,
    );
    const ix = clamp(sx * (desktop ? 1.45 : 0.7) * response, -1.1, 1.1),
      iy = clamp(sy * (desktop ? 1.45 : 0.7) * response, -1.1, 1.1);
    if (Math.hypot(sx, sy) > 1e-5) this.markActivity();
    if (this.freeRoll && (ix || iy)) {
      this.angular(
        -iy * (desktop ? 4.4 : 3.8),
        ix * (desktop ? 4.6 : 3.8),
        (ix * 0.9 - iy * 0.6) * (desktop ? 4.2 : 2.7),
        0.82,
      );
    }
    if (this.floatMode === "free") {
      const travel = Math.max(0.55, Math.min(7, this.aspect));
      this.body.v.x = clamp(this.body.v.x + ix * travel, -3.6, 3.6);
      this.body.v.y = clamp(this.body.v.y + iy, -2.6, 2.6);
    } else if (desktop) {
      this.body.v.x = clamp(this.body.v.x + ix, -1.5, 1.5);
      this.body.v.y = clamp(this.body.v.y + iy, -1.5, 1.5);
    }
    this.energy = clamp(
      this.energy + Math.hypot(ix, iy) * (desktop ? 1.1 : 0.6),
      0,
      2.4,
    );
    if (ix || iy) {
      this.goodies.drag(ix, iy);
      const push = Math.hypot(ix, iy);
      this.current.x = clamp(this.current.x + ix * 0.28, -0.65, 0.65);
      this.current.y = clamp(this.current.y + iy * 0.28, -0.65, 0.65);
      if (push > 0.035)
        this.bed.erode(
          this.settledCount * Math.min(0.58, push * 0.55),
          ix * 0.36,
          0,
          0.13 + push * 0.19,
        );
    }
    for (const f of this.flakes) {
      if (f.settled) continue;
      f.v.x = clamp(f.v.x + ix * 0.52, -1.1, 1.1);
      f.v.y = clamp(f.v.y + iy * 0.52, -1.1, 1.1);
    }
  }
  advance(seconds: number) {
    if (this.quiet) return;
    if (!finite(seconds)) return;
    this.accumulator += clamp(seconds, 0, 0.08);
    while (this.accumulator >= 1 / 90) {
      this.step(1 / 90);
      this.accumulator -= 1 / 90;
    }
  }
  step(h: number) {
    this.t += h;
    this.energy *= Math.exp(-0.88 * h);
    if (![this.target.x, this.target.y, this.target.z].every(finite))
      this.target = neutralTilt();
    const tiltGain = this.response.tilt / 100;
    const inputGain = this.pointerActive ? 1 : tiltGain;
    const active = this.pointerActive
      ? this.response.drag > 0
      : this.actualTilt || !isNeutral(this.target);
    this.manageFloatPhase(active);
    const freelyActive =
      this.floatMode === "center" || this.floatPhase === "free";
    const neutral = neutralTilt();
    // Snow always settles naturally without input; sensitivity multiplies device tilt, not drag.
    const desired = vec(
      neutral.x + (this.target.x - neutral.x) * inputGain,
      neutral.y + (this.target.y - neutral.y) * inputGain,
      neutral.z + (this.target.z - neutral.z) * inputGain,
    );
    // Liquid carries a transient current during a change in orientation, then
    // damps out even if the device is held tilted. No fluid-grid solve.
    const flow = this.current,
      fluidDrag = Math.exp(-1.7 * h);
    flow.x = (flow.x + (desired.x - this.gravity.x) * h * 1.8) * fluidDrag;
    flow.y = (flow.y + (desired.y - this.gravity.y) * h * 1.8) * fluidDrag;
    flow.z = (flow.z + (desired.z - this.gravity.z) * h * 0.7) * fluidDrag;
    easeVec(this.gravity, desired, 1 - Math.exp(-7 * h));
    const angularGain =
      (this.response.roll / 100) *
      (this.pointerActive ? (this.response.drag > 0 ? 1 : 0) : tiltGain);
    // Pointer travel already supplies torque; only actual tilt observations add rotational inertia here.
    this.roll.observeGravity(
      this.target,
      this.freeRoll && !this.pointerActive && freelyActive,
      angularGain,
    );
    this.roll.step(h, this.freeRoll && this.response.roll > 0 && freelyActive);
    const { p, v } = this.body,
      e = this.energy,
      t = this.t,
      g = this.gravity;
    const force =
      active && freelyActive
        ? vec(
            this.target.x * inputGain,
            this.target.y * inputGain,
            this.pointerActive ? 0 : this.target.z * inputGain,
          )
        : vec();
    easeVec(this.drive, force, 1 - Math.exp(-9 * h));
    if (
      this.floatMode === "free" &&
      (this.floatPhase === "returning" || this.floatPhase === "idle")
    ) {
      // Uninterrupted critical damping to the original home. Static gravity cannot fight the return.
      v.x += -4.8 * p.x * h;
      v.y += -4.8 * (p.y + 0.02) * h;
      v.z += -4.8 * p.z * h;
      for (const k of ["x", "y", "z"] as const) v[k] *= Math.exp(-4.5 * h);
    } else if (this.floatMode === "free") {
      // While active and settling there is no centering tether; impulses use the full chamber.

      const travel = Math.max(0.45, Math.min(7, this.aspect));
      v.x +=
        (this.drive.x * 1.85 * travel + e * Math.cos(t * 2.8) * 0.38 * travel) *
        h;
      v.y += (this.drive.y * 1.75 + e * Math.sin(t * 2.3) * 0.38) * h;
      v.z += (this.drive.z * 0.66 + e * Math.sin(t * 1.76) * 0.12) * h;
      const drag = Math.exp(-1.42 * h);
      v.x = clamp(v.x * drag, -3.6, 3.6);
      v.y = clamp(v.y * drag, -2.6, 2.6);
      v.z = clamp(v.z * drag, -1.6, 1.6);
    } else {
      // Opt-in center orbit: a damped spring towards a small moving center.
      const gx = clamp(g.x * 0.13 * Math.min(this.aspect, 1.6), -0.24, 0.24),
        gy = clamp(g.y * 0.13, -0.17, 0.17);
      v.x += (2.65 * (gx - p.x) + e * Math.cos(t * 2.8) * 0.3) * h;
      v.y += (2.65 * (gy - p.y) + e * Math.sin(t * 2.3) * 0.3) * h;
      v.z += 2.65 * (clamp(g.z * 0.06, -0.08, 0.08) - p.z) * h;
      for (const k of ["x", "y", "z"] as const) v[k] *= Math.exp(-2.6 * h);
    }
    for (const k of ["x", "y", "z"] as const) p[k] += v[k] * h;
    const bounds = this.heroBounds();
    if (this.freeRoll && freelyActive && this.t - this.lastImpact > 0.17) {
      // A glancing collision can impart spin; do not amplify contacts from a rotating box alone.
      for (const [k, a, b] of [
        ["x", "y", "z"],
        ["y", "z", "x"],
        ["z", "x", "y"],
      ] as const) {
        const side = Math.sign(p[k]);
        const hitSpeed = side * v[k];
        if (Math.abs(p[k]) > bounds[k] && hitSpeed > 0.33) {
          const torque = vec();
          torque[a] = side * v[b] * 1.4;
          torque[b] = -side * v[a] * 1.4 + side * hitSpeed * 0.45;
          this.angular(torque.x, torque.y, torque.z, 0.28);
          this.lastImpact = this.t;
          break;
        }
      }
    }
    // Tiny repeated wall contacts settle instead of buzzing from liquid gravity.
    for (const k of ["x", "y", "z"] as const) {
      if (Math.abs(p[k]) > bounds[k]) {
        const side = Math.sign(p[k]);
        p[k] = side * bounds[k];
        if (side * v[k] > 0) v[k] = Math.abs(v[k]) < 0.18 ? 0 : -v[k] * 0.26;
      }
    }
    const visualCenter = this.displayPosition();
    const lim = { x: this.aspect - 0.005, y: 0.99, z: 0.45 },
      damp = Math.exp(-1.12 * h),
      size = this.heroSize(),
      shell = vec(
        size * this.shape.x * 0.31,
        size * this.shape.y * 0.36,
        size * this.shape.z * 0.36,
      );
    this.inverse.copy(this.roll.q).invert();
    const maxShell = Math.max(shell.x, shell.y, shell.z);
    const hasGoodies = this.goodies.bodies.length > 0;
    if (hasGoodies) {
      this.goodies.step(
        h,
        t,
        this.aspect,
        g,
        flow,
        e,
        visualCenter,
        v,
        this.roll.q,
        this.roll.omega,
        this.shape,
        size,
      );
      const kick = this.goodies.reaction,
        twist = this.goodies.twist;
      // A moving prop gives the heavier figure a light bump, without changing its home/return state.
      v.x += kick.x;
      v.y += kick.y;
      v.z += kick.z;
      if (freelyActive && twist.lengthSq() > 0)
        this.angular(twist.x, twist.y, twist.z, 0.13);
    }
    const down = g.y < -0.23 && Math.abs(g.x) < 1.12 && e < 0.32;
    this.bedClock += h;
    if (this.bedClock >= 1 / 24) {
      this.bedClock %= 1 / 24;
      if (this.bed.count) {
        // Inversion makes the floor the ceiling. Milder shear only skims the
        // exposed grains, leaving the core of a drift at rest.
        const tip = Math.max(0, Math.abs(g.x) - 0.63),
          inverted = g.y > 0.08,
          // Face-up/down: little normal load is left on the old floor, even if
          // there is no sideways tilt or positive vertical acceleration.
          unloaded = Math.max(0, g.y + 0.2) * Math.min(1, Math.abs(g.z)) * 0.75;
        const erosion = inverted
          ? Math.max(4, this.flakes.length * 0.19)
          : this.bed.count *
            (tip * 0.1 + unloaded + Math.max(0, e - 0.26) * 0.09);
        this.bed.erode(
          erosion,
          g.x * 0.19 + flow.x * 0.32,
          (g.z + 0.65) * 0.045,
          inverted ? 0.27 : 0.1 + Math.min(e, 1.5) * 0.14,
        );
        this.bed.relax(g.x + flow.x * 0.55, g.y, g.z + flow.z, e);
      }
    }
    const follow = 1 - Math.exp(-24 * h),
      capacity = this.groundCapacity;
    for (const f of this.flakes) {
      if (f.settled) {
        f.p.x += (f.restX! - f.p.x) * follow;
        f.p.y += (f.restY! - f.p.y) * follow;
        f.p.z += (f.restZ! - f.p.z) * follow;
        continue;
      }
      const q = f.p,
        w = f.v,
        d = f.glitter ? f.weight * 0.58 : f.weight;
      w.x +=
        (g.x * d +
          flow.x * (f.glitter ? 1.28 : 0.94) +
          (0.01 + e * 0.85) *
            Math.sin(t * 1.72 + q.y * 5 + q.z * 4 + f.seed * 0.24)) *
        h;
      w.y +=
        (g.y * d +
          flow.y * (f.glitter ? 1.28 : 0.94) +
          (0.005 + e * 0.63) * Math.cos(t * 1.1 + q.x * 4 + f.seed * 0.24)) *
        h;
      w.z +=
        (g.z * d * 0.32 +
          flow.z +
          (0.003 + e * 0.45) * Math.sin(t * 1.22 + q.x * 3 - q.y * 4)) *
        h;
      w.x *= damp;
      q.x += w.x * h;
      w.y *= damp;
      q.y += w.y * h;
      w.z *= damp;
      q.z += w.z * h;
      this.repelRolling(f, visualCenter, shell, maxShell);
      if (hasGoodies) this.goodies.deflectFlake(f);
      confine(f, lim, 0.1);
      // Treat the bed as a contact surface, not just the bottom of the glass.
      // Skip grid lookups for flakes clearly above even a compressed bank.
      if (
        down &&
        w.y <= 0 &&
        q.y < -0.43 &&
        q.y <= this.bed.surface(q.x, q.z) + 0.003
      ) {
        if (!f.glitter && this.settledCount < capacity) this.bed.deposit(f);
        else this.recycle(f);
      }
    }
  }
}
