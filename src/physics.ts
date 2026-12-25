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
  for (const k of ["x", "y", "z"] as const) {
    if (Math.abs(body.p[k]) > l[k]) {
      const sign = Math.sign(body.p[k]);
      body.p[k] = sign * l[k];
      if (sign * body.v[k] > 0) body.v[k] *= -bounce;
    }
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
};
export const MAX_FLAKES = 1200;
export class GlobeSim {
  readonly body: Body = { p: vec(0, -0.02, 0), v: vec() };
  readonly roll = new FreeRoll();
  freeRoll = true;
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
  quiet = false;
  shape = vec(1, 1, 0.65);
  random: () => number;
  groundLimit = 45;
  settledCount = 0;
  private pile = new Map<number, number>();
  constructor(count = 650, rng = Math.random) {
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
    this.groundLimit = clamp(percent, 0, 100);
    this.rebuildPile();
  }
  private bin(x: number) {
    return Math.floor((x + this.aspect) / 0.033);
  }
  private settle(f: Flake) {
    const k = this.bin(f.p.x),
      level = this.pile.get(k) ?? 0;
    this.pile.set(k, level + 1);
    this.settledCount++;
    f.settled = true;
    f.p.y = -0.974 + Math.min(0.19, level * 0.008 + (f.seed % 1) * 0.004);
    f.v = vec();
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
    this.pile.clear();
    this.settledCount = 0;
    for (const f of this.flakes) {
      if (!f.settled) continue;
      f.settled = false;
      if (this.settledCount < this.groundCapacity) this.settle(f);
      else this.recycle(f);
    }
  }
  private loosenGround() {
    if (!this.settledCount) return;
    this.pile.clear();
    this.settledCount = 0;
    for (const f of this.flakes) {
      if (!f.settled) continue;
      f.settled = false;
      f.v.y = 0.12 + this.random() * 0.16;
      f.v.x = (this.random() - 0.5) * 0.15;
    }
  }
  resize(aspect: number) {
    const next = clamp(aspect, 0.25, 5);
    if (next !== this.aspect) {
      for (const f of this.flakes) f.p.x *= next / this.aspect;
      this.body.p.x *= next / this.aspect;
      this.aspect = next;
      this.rebuildPile();
    }
    confine(this.body, this.heroBounds(), 0);
  }
  /** Preserve the familiar upright size; yield only as much as necessary while rolling in narrow devices. */
  heroSize() {
    const half = this.roll.halfExtents(this.shape);
    const upright = this.shape.x * 0.96 + this.shape.z * 0.32;
    return Math.min(
      0.95,
      (this.aspect * 1.43) / Math.max(0.35, upright),
      (this.aspect - 0.025) / Math.max(0.025, half.x),
      0.83 / Math.max(0.05, half.y),
      0.745 / Math.max(0.05, half.z),
    );
  }
  heroBounds() {
    const half = this.roll.halfExtents(this.shape),
      s = this.heroSize();
    return vec(
      Math.max(0, this.aspect - 0.02 - s * half.x),
      Math.max(0, 0.86 - s * half.y),
      Math.max(0, 0.77 - s * half.z),
    );
  }
  stir(strength = 1) {
    if (this.quiet) return;
    strength = clamp(strength, 0, 2.4);
    this.loosenGround();
    this.energy = clamp(this.energy + strength, 0, 2.4);
    for (const f of this.flakes) {
      f.v.x += (this.random() - 0.5) * 0.5 * strength;
      f.v.y += (this.random() - 0.35) * 0.54 * strength;
      f.v.z += (this.random() - 0.5) * 0.32 * strength;
    }
    this.body.v.x += (this.random() - 0.5) * 0.22 * strength;
    this.body.v.y += 0.1 * strength;
    if (this.freeRoll && strength > 0) {
      const phase = this.t * 1.9 + this.random() * 6.28;
      const ax = 1.15 + Math.sin(phase),
        ay = 1.25 + Math.cos(phase),
        az = 1.1 + Math.sin(phase + 1.4);
      const factor = (4.8 * strength) / Math.hypot(ax, ay, az);
      this.roll.kick(ax * factor, ay * factor, az * factor, 1.45);
    }
  }
  /** Pointer travel in chamber-relative units, not event-rate dependent. Desktop throws the liquid more strongly. */
  drag(dx: number, dy: number, sx: number, sy: number, desktop: boolean) {
    if (this.quiet) return;
    const power = desktop ? 1.65 : 1;
    this.target = vec(
      clamp(dx * (desktop ? 1.8 : 1), -power, power),
      clamp(dy * (desktop ? 1.8 : 1), -power, power),
      -0.25,
    );
    const ix = clamp(sx * (desktop ? 1.45 : 0.32), -0.6, 0.6),
      iy = clamp(sy * (desktop ? 1.45 : 0.32), -0.6, 0.6);
    if (this.freeRoll && (ix || iy)) {
      this.roll.kick(
        -iy * (desktop ? 4.4 : 3.8),
        ix * (desktop ? 4.6 : 3.8),
        (ix * 0.9 - iy * 0.6) * (desktop ? 4.2 : 2.7),
        0.82,
      );
    }
    if (desktop) {
      this.body.v.x = clamp(this.body.v.x + ix, -1.5, 1.5);
      this.body.v.y = clamp(this.body.v.y + iy, -1.5, 1.5);
      this.energy = clamp(this.energy + Math.hypot(ix, iy) * 1.1, 0, 2.4);
    }
    if (this.energy > 0.22) this.loosenGround();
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
    this.roll.observeGravity(this.target, this.freeRoll);
    this.roll.step(h, this.freeRoll);
    easeVec(this.gravity, this.target, 1 - Math.exp(-7 * h));
    const { p, v } = this.body;
    const e = this.energy,
      t = this.t,
      g = this.gravity;
    v.x +=
      (g.x * 0.25 -
        p.x * 0.21 +
        Math.sin(t * 0.84) * 0.019 +
        e * Math.cos(t * 2.8) * 0.3) *
      h;
    v.y +=
      (g.y * 0.14 -
        p.y * 0.52 +
        Math.sin(t * 1.25) * 0.028 +
        e * Math.sin(t * 2.3) * 0.3) *
      h;
    v.z += (g.z * 0.06 - p.z * 0.72) * h;
    for (const k of ["x", "y", "z"] as const) {
      v[k] *= Math.exp(-1.45 * h);
      p[k] += v[k] * h;
    }
    const bounds = this.heroBounds();
    if (this.freeRoll && this.t - this.lastImpact > 0.17) {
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
          this.roll.kick(torque.x, torque.y, torque.z, 0.28);
          this.lastImpact = this.t;
          break;
        }
      }
    }
    confine(this.body, bounds, 0.26);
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
    const down = g.y < -0.38 && Math.abs(g.x) < 0.62 && e < 0.2;
    if (this.settledCount && (g.y > -0.25 || Math.abs(g.x) > 0.78 || e > 0.4))
      this.loosenGround();
    for (const f of this.flakes) {
      if (f.settled) continue;
      const q = f.p,
        w = f.v,
        d = f.glitter ? f.weight * 0.58 : f.weight;
      w.x +=
        (g.x * d +
          (0.01 + e * 0.85) *
            Math.sin(t * 1.72 + q.y * 5 + q.z * 4 + f.seed * 0.24)) *
        h;
      w.y +=
        (g.y * d +
          (0.005 + e * 0.63) * Math.cos(t * 1.1 + q.x * 4 + f.seed * 0.24)) *
        h;
      w.z +=
        (g.z * d * 0.32 +
          (0.003 + e * 0.45) * Math.sin(t * 1.22 + q.x * 3 - q.y * 4)) *
        h;
      for (const k of ["x", "y", "z"] as const) {
        w[k] *= damp;
        q[k] += w[k] * h;
      }
      this.repelRolling(f, p, shell, maxShell);
      confine(f, lim, 0.1);
      if (down && q.y <= -0.974) {
        if (!f.glitter && this.settledCount < this.groundCapacity)
          this.settle(f);
        else this.recycle(f);
      }
    }
  }
}
