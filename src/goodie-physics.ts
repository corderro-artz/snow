import { Quaternion, Vector3 } from "three";
import type { Body, V } from "./physics";

export const goodieIds = [
  "hot-coffee",
  "iced-coffee",
  "wool-ball",
  "almond-bar",
] as const;
export type GoodieId = (typeof goodieIds)[number];
const kinds = {
  "hot-coffee": { mass: 0.8, sink: 0.5, damping: 1.25, bounce: 0.28 },
  "iced-coffee": { mass: 1.2, sink: 0.78, damping: 0.99, bounce: 0.21 },
  "wool-ball": { mass: 0.6, sink: 0.24, damping: 1.85, bounce: 0.34 },
  "almond-bar": { mass: 0.7, sink: 0.66, damping: 1.45, bounce: 0.24 },
};
const axes = ["x", "y", "z"] as const;
const indices = [0, 1, 2] as const;
const worldAxes = [
  new Vector3(1, 0, 0),
  new Vector3(0, 1, 0),
  new Vector3(0, 0, 1),
] as const;
const num = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));
const valid = (v: V) =>
  Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
type Box = {
  p: Vector3;
  v: Vector3;
  q: Quaternion;
  omega: Vector3;
  half: Vector3;
  axis: Vector3[];
  extent: Vector3;
  radius: number;
};
function box(): Box {
  return {
    p: new Vector3(),
    v: new Vector3(),
    q: new Quaternion(),
    omega: new Vector3(),
    half: new Vector3(),
    axis: worldAxes.map((a) => a.clone()),
    extent: new Vector3(),
    radius: 0,
  };
}
export type GoodieBody = Box & {
  id: GoodieId;
  phase: number;
  authored: Vector3;
  scale: number;
  mass: number;
  bounce: number;
  /** Event counters make contact visible to regression tests without driving it from the renderer. */
  walls: number;
  bumps: number;
  heroBumps: number;
};
function orient(b: Box) {
  for (const i of indices) b.axis[i].copy(worldAxes[i]).applyQuaternion(b.q);
  for (const k of axes)
    b.extent[k] =
      Math.abs(b.axis[0][k]) * b.half.x +
      Math.abs(b.axis[1][k]) * b.half.y +
      Math.abs(b.axis[2][k]) * b.half.z;
}
function project(b: Box, n: Vector3) {
  return (
    Math.abs(b.axis[0].dot(n)) * b.half.x +
    Math.abs(b.axis[1].dot(n)) * b.half.y +
    Math.abs(b.axis[2].dot(n)) * b.half.z
  );
}
/** Independent of particles/rendering. Up to four bodies, 6 body pairs and 4 kinematic
 * avatar pairs per sweep. Exact oriented bounds at walls and 15-axis SAT narrow phase.
 * UI owns model loading; positions refer to geometric centers. */
export class GoodieWorld {
  readonly bodies: GoodieBody[] = [];
  private serial = 0;
  private hero = box();
  private n = new Vector3();
  private separ = new Vector3();
  private temp = new Vector3();
  private axisTest = new Vector3();
  private best = new Vector3();
  private depth = 0;
  private dq = new Quaternion();
  private rA = new Vector3();
  private rB = new Vector3();
  private va = new Vector3();
  private vb = new Vector3();
  private impulse = new Vector3();
  private torque = new Vector3();
  private lastAspect = 1;
  private still = false;
  private anchor = { x: 0, y: -0.02, hx: 0.2, hy: 0.48 };
  /** Reduced motion has no simulation ticks, so arrange stationary toys explicitly rather
   * than freezing four overlapping drop poses. No extra work in normal moving frames. */
  staticLayout(
    quiet: boolean,
    aspect: number,
    center: V,
    halfX: number,
    halfY: number,
  ) {
    const previous = this.still;
    this.still = quiet;
    this.lastAspect = aspect;
    if (!quiet) {
      if (previous)
        for (const b of this.bodies) {
          this.fit(b, aspect);
          orient(b);
          this.walls(b, aspect);
        }
      return;
    }
    this.anchor = { x: center.x, y: center.y, hx: halfX, hy: halfY };
    this.arrange();
  }
  private arrange() {
    const a = this.lastAspect,
      placed: GoodieBody[] = [];
    const overlap = (
      x: number,
      y: number,
      hw: number,
      hh: number,
      cx: number,
      cy: number,
      hx: number,
      hy: number,
    ) =>
      Math.max(0, hw + hx + 0.012 - Math.abs(x - cx)) *
      Math.max(0, hh + hy + 0.012 - Math.abs(y - cy));
    for (const id of goodieIds) {
      const b = this.get(id);
      if (!b) continue;
      this.fit(b, a);
      b.q.identity();
      orient(b);
      const cap = Math.max(0.006, (a - 0.02) * 0.44);
      if (b.extent.x > cap) {
        b.scale *= cap / b.extent.x;
        b.half.copy(b.authored).multiplyScalar(b.scale);
        b.radius = b.half.length();
        orient(b);
      }
      const i = goodieIds.indexOf(id),
        sx = i % 2 === 0 ? -1 : 1,
        sy = i < 2 ? 1 : -1,
        xlim = Math.max(0, a - 0.016 - b.extent.x),
        ylim = 0.965 - b.extent.y,
        px = sx * Math.min(xlim, a * 0.69, 0.9),
        py = sy * Math.min(ylim, sy > 0 ? 0.63 : 0.72);
      let best = Infinity,
        bx = px,
        by = py;
      const xs = [px, -px, -xlim, xlim, 0, -xlim * 0.5, xlim * 0.5],
        ys = [py, -py, ylim, -ylim, 0.43, -0.43, 0];
      for (const x of xs)
        for (const y of ys) {
          let penalty = overlap(
            x,
            y,
            b.extent.x,
            b.extent.y,
            this.anchor.x,
            this.anchor.y,
            this.anchor.hx,
            this.anchor.hy,
          );
          for (const other of placed)
            penalty +=
              3 *
              overlap(
                x,
                y,
                b.extent.x,
                b.extent.y,
                other.p.x,
                other.p.y,
                other.extent.x,
                other.extent.y,
              );
          const cost =
            penalty * 1e7 + Math.pow(x - px, 2) + Math.pow(y - py, 2);
          if (cost < best) {
            best = cost;
            bx = x;
            by = y;
          }
        }
      b.p.set(bx, by, 0.24);
      b.v.set(0, 0, 0);
      b.omega.set(0, 0, 0);
      placed.push(b);
    }
  }
  readonly reaction = new Vector3();
  readonly twist = new Vector3();
  get(id: GoodieId) {
    return this.bodies.find((b) => b.id === id);
  }
  add(id: GoodieId, halves: V, aspect = this.lastAspect) {
    const old = this.get(id);
    if (old) return old;
    if (
      !goodieIds.includes(id) ||
      !valid(halves) ||
      Math.min(halves.x, halves.y, halves.z) <= 0
    )
      throw Error("Invalid goodie bounds");
    const i = goodieIds.indexOf(id),
      kind = kinds[id],
      turn = ++this.serial;
    const b: GoodieBody = {
      ...box(),
      id,
      phase: i * 1.84 + turn * 0.24,
      authored: new Vector3(halves.x, halves.y, halves.z),
      scale: 1,
      mass: kind.mass,
      bounce: kind.bounce,
      walls: 0,
      bumps: 0,
      heroBumps: 0,
    };
    const a = Number.isFinite(aspect) ? num(aspect, 0.05, 20) : 1;
    this.fit(b, a);
    this.lastAspect = a;
    // Stagger the entry points; choose an alternate depth lane when another piece is near.
    b.p.set(
      [-0.61, 0.59, -0.35, 0.34][i] * Math.min(a, 1.05),
      0.69 - b.half.y,
      i % 2 === 0 ? 0.22 : -0.18,
    );
    for (const other of this.bodies)
      if (b.p.distanceToSquared(other.p) < (b.radius + other.radius) ** 2)
        b.p.z = b.p.z > 0 ? -0.43 : 0.43;
    b.v.set((i % 2 === 0 ? 1 : -1) * 0.13, -0.36, 0.06 * Math.cos(b.phase));
    b.omega.set(
      0.4 * Math.cos(b.phase),
      0.65 * Math.sin(b.phase),
      i % 2 === 0 ? -0.48 : 0.49,
    );
    orient(b);
    this.walls(b, a);
    this.bodies.push(b);
    if (this.still) this.arrange();
    return b;
  }
  remove(id: GoodieId) {
    const i = this.bodies.findIndex((b) => b.id === id);
    if (i < 0) return false;
    this.bodies.splice(i, 1);
    if (this.still) this.arrange();
    return true;
  }
  clear() {
    this.bodies.length = 0;
  }
  private fit(b: GoodieBody, a: number) {
    // Never clip on change to an exceptionally narrow viewport; normal phones retain 1:1 scale.
    b.scale = Math.min(
      1,
      Math.max(0.015, a - 0.016) / b.authored.length(),
      0.735 / b.authored.length(),
    );
    b.half.copy(b.authored).multiplyScalar(b.scale);
    b.radius = b.half.length();
  }
  resize(from: number, to: number) {
    this.lastAspect = to;
    for (const b of this.bodies) {
      if (from > 0) b.p.x *= to / from;
      this.fit(b, to);
      orient(b);
      this.walls(b, to);
    }
  }
  nudge(id: GoodieId, dx = 0, dy = 0, gain = 1) {
    const b = this.get(id);
    if (!b || ![dx, dy, gain].every(Number.isFinite) || gain <= 0) return false;
    const k = num(gain, 0, 2);
    dx = num(dx, -1, 1);
    dy = num(dy, -1, 1);
    b.v.x += (dx * 0.76 + Math.cos(++b.phase) * 0.18) * k;
    b.v.y += (0.39 + dy * 0.64) * k;
    b.v.z += Math.sin(b.phase) * 0.23 * k;
    b.omega.x += (-dy * 2.1 + 1.07) * k;
    b.omega.y += (dx * 2.35 + 0.92) * k;
    b.omega.z += Math.cos(b.phase) * 2.7 * k;
    b.v.clampLength(0, 2.8);
    b.omega.clampLength(0, 9);
    return true;
  }
  stir(strength: number, t: number) {
    if (!Number.isFinite(strength) || strength <= 0) return;
    for (const b of this.bodies) {
      const a = b.phase + t * 1.79,
        k = num(strength, 0, 3.8) / Math.sqrt(b.mass);
      b.v.x += Math.cos(a) * 0.5 * k;
      b.v.y += (0.34 + Math.sin(a) * 0.35) * k;
      b.v.z += Math.sin(a + 1.2) * 0.38 * k;
      b.omega.x += Math.cos(a) * 2.2 * k;
      b.omega.y += Math.sin(a + 0.8) * 2.2 * k;
      b.omega.z += Math.cos(a + 0.3) * 2.6 * k;
      b.v.clampLength(0, 2.8);
      b.omega.clampLength(0, 9);
    }
  }
  drag(dx: number, dy: number) {
    for (const b of this.bodies) {
      const f = 0.77 / Math.sqrt(b.mass);
      b.v.x += dx * f;
      b.v.y += dy * f;
      b.v.z += (dy * 0.15 - dx * 0.09) * f;
      b.omega.x -= dy * 2.9 * f;
      b.omega.y += dx * 3.2 * f;
      b.omega.z += (dx * 0.8 - dy) * 2 * f;
      b.v.clampLength(0, 2.8);
      b.omega.clampLength(0, 9);
    }
  }
  private walls(b: GoodieBody, aspect: number) {
    for (const i of indices) {
      const k = axes[i],
        j = axes[(i + 1) % 3],
        l = axes[(i + 2) % 3];
      const limit = Math.max(
        0,
        (i === 0 ? aspect - 0.012 : i === 1 ? 0.983 : 0.75) - b.extent[k],
      );
      if (Math.abs(b.p[k]) <= limit) continue;
      const sign = Math.sign(b.p[k]);
      b.p[k] = sign * limit;
      const hit = sign * b.v[k];
      if (hit <= 0) continue;
      // A sliding contact has friction. A sloping object can tip on its first touching corner.
      b.v[k] = hit < 0.1 ? 0 : -b.v[k] * b.bounce;
      if (hit > 0.11) {
        b.walls++;
        b.omega[j] += sign * (b.v[l] * 1.6 + hit * 0.19);
        b.omega[l] -= sign * b.v[j] * 1.6;
      } else b.omega.multiplyScalar(0.97);
      b.v[j] *= hit < 0.1 ? 0.985 : 0.92;
      b.v[l] *= hit < 0.1 ? 0.985 : 0.92;
    }
  }
  /** Returns minimum separating normal from A to B. Extents are recomputed once per pose. */
  private contact(a: Box, b: Box) {
    const d = this.separ.subVectors(b.p, a.p);
    if (
      Math.abs(d.x) >= a.extent.x + b.extent.x ||
      Math.abs(d.y) >= a.extent.y + b.extent.y ||
      Math.abs(d.z) >= a.extent.z + b.extent.z
    )
      return false;
    this.depth = Infinity;
    const check = (n: Vector3) => {
      const d2 = n.lengthSq();
      if (d2 < 1e-8) return true;
      const dot = d.dot(n),
        pen = (project(a, n) + project(b, n) - Math.abs(dot)) / Math.sqrt(d2);
      if (pen <= 0) return false;
      if (pen < this.depth) {
        this.depth = pen;
        this.best.copy(n).multiplyScalar((dot < 0 ? -1 : 1) / Math.sqrt(d2));
      }
      return true;
    };
    for (const i of indices)
      if (!check(a.axis[i]) || !check(b.axis[i])) return false;
    for (const i of indices)
      for (const j of indices)
        if (!check(this.axisTest.crossVectors(a.axis[i], b.axis[j])))
          return false;
    return true;
  }
  private point(b: Box, n: Vector3, other: Box, out: Vector3) {
    // Weighted center of the facing patch; coplanar face contacts should not flip as dot crosses zero.
    out.set(0, 0, 0);
    const delta = this.temp.subVectors(other.p, b.p);
    for (const i of indices) {
      const a = b.axis[i],
        h = b.half[axes[i]],
        dot = a.dot(n);
      const edge = num(dot * 4, -1, 1),
        u = num(delta.dot(a) * 0.5, -h, h);
      out.addScaledVector(a, edge * h + (1 - Math.abs(edge)) * u);
    }
  }
  private collide(a: GoodieBody, b: Box, other?: GoodieBody) {
    if (!this.contact(a, b)) return;
    const n = this.best,
      ia = 1 / a.mass,
      ib = other ? 1 / other.mass : 0,
      sum = ia + ib;
    const pen = this.depth + 0.00002;
    a.p.addScaledVector(n, (-pen * ia) / sum);
    if (other) b.p.addScaledVector(n, (pen * ib) / sum);
    this.point(a, n, b, this.rA);
    this.point(b, this.n.copy(n).negate(), a, this.rB);
    this.va.crossVectors(a.omega, this.rA).add(a.v);
    this.vb.crossVectors(b.omega, this.rB).add(b.v);
    const speed = this.vb.sub(this.va).dot(n);
    if (speed >= 0) return;
    // Isotropic inertia approx to keep spinning boxes stable at drink/candy sizes.
    const iiA = ia / (0.4 * a.radius * a.radius),
      iiB = other ? ib / (0.4 * b.radius * b.radius) : 0;
    const inv =
      sum +
      this.torque.crossVectors(this.rA, n).lengthSq() * iiA +
      this.torque.crossVectors(this.rB, n).lengthSq() * iiB;
    const j =
      (-(1 + (speed < -0.1 ? Math.min(a.bounce, other?.bounce ?? 0.28) : 0)) *
        speed) /
      inv;
    this.impulse.copy(n).multiplyScalar(j);
    a.v.addScaledVector(this.impulse, -ia);
    a.omega.addScaledVector(
      this.torque.crossVectors(this.rA, this.impulse),
      -iiA,
    );
    if (other) {
      b.v.addScaledVector(this.impulse, ib);
      b.omega.addScaledVector(
        this.torque.crossVectors(this.rB, this.impulse),
        iiB,
      );
    }
    if (!other && speed < -0.18) {
      this.reaction.addScaledVector(this.impulse, 0.13).clampLength(0, 0.22);
      this.twist
        .addScaledVector(this.torque.crossVectors(this.rB, this.impulse), 1.15)
        .clampLength(0, 0.44);
    }
    if (speed < -0.035) {
      if (other) {
        a.bumps++;
        other.bumps++;
      } else a.heroBumps++;
    }
  }
  step(
    dt: number,
    t: number,
    aspect: number,
    gravity: V,
    current: V,
    energy: number,
    center: V,
    heroV: V,
    q: Quaternion,
    heroOmega: Vector3,
    shape: V,
    size: number,
  ) {
    this.reaction.set(0, 0, 0);
    this.twist.set(0, 0, 0);
    if (!this.bodies.length) return;
    const h = this.hero;
    h.p.set(center.x, center.y, center.z);
    h.v.set(heroV.x, heroV.y, heroV.z);
    h.q.copy(q);
    h.omega.copy(heroOmega);
    h.half.set(
      shape.x * 0.41 * size,
      shape.y * 0.47 * size,
      shape.z * 0.4 * size,
    );
    h.radius = h.half.length();
    orient(h);
    for (const b of this.bodies) {
      const type = kinds[b.id],
        a = b.phase + t * 2.1,
        drag = Math.exp(-type.damping * dt);
      b.v.x +=
        (gravity.x * type.sink +
          current.x * 1.9 +
          energy * Math.sin(a) * 0.55) *
        dt;
      b.v.y +=
        (gravity.y * type.sink +
          current.y * 1.8 +
          energy * Math.cos(a * 1.3) * 0.53) *
        dt;
      b.v.z +=
        (gravity.z * type.sink * 0.44 +
          current.z * 1.6 +
          energy * Math.sin(a + 0.8) * 0.34) *
        dt;
      b.v.multiplyScalar(drag).clampLength(0, 2.8);
      b.omega.x += (current.y * 0.9 + energy * Math.cos(a) * 0.55) * dt;
      b.omega.y += (current.x + energy * Math.sin(a) * 0.6) * dt;
      b.omega.multiplyScalar(Math.exp(-0.96 * dt)).clampLength(0, 9);
      b.p.addScaledVector(b.v, dt);
      const angular = b.omega.length();
      if (angular > 1e-8) {
        this.dq.setFromAxisAngle(
          this.temp.copy(b.omega).multiplyScalar(1 / angular),
          angular * dt,
        );
        b.q.premultiply(this.dq).normalize();
      }
      orient(b);
      this.walls(b, aspect);
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < this.bodies.length; i++) {
        const a = this.bodies[i];
        this.collide(a, h); // The avatar is the heavier body; return only brief, bounded collision impulses to its controller.
        for (let j = i + 1; j < this.bodies.length; j++)
          this.collide(a, this.bodies[j], this.bodies[j]);
      }
      for (const b of this.bodies) this.walls(b, aspect);
    }
  }
  /** One-way local displacement; settled pile grains do not enter this loop. No particle pairs. */
  deflectFlake(f: Body) {
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i],
        dx = f.p.x - b.p.x,
        dy = f.p.y - b.p.y,
        dz = f.p.z - b.p.z;
      if (
        Math.abs(dx) > b.extent.x ||
        Math.abs(dy) > b.extent.y ||
        Math.abs(dz) > b.extent.z
      )
        continue;
      const d = this.temp.set(dx, dy, dz);
      const x = d.dot(b.axis[0]) / b.half.x,
        y = d.dot(b.axis[1]) / b.half.y,
        z = d.dot(b.axis[2]) / b.half.z;
      const s = x * x + y * y + z * z;
      if (s >= 1) continue;
      const inv = s > 1e-10 ? 1 / Math.sqrt(s) : 0;
      if (inv) d.multiplyScalar(inv);
      else d.copy(b.axis[1]).multiplyScalar(b.half.y);
      f.p.x = b.p.x + d.x;
      f.p.y = b.p.y + d.y;
      f.p.z = b.p.z + d.z;
      const n = this.n
        .copy(b.axis[0])
        .multiplyScalar(x / b.half.x)
        .addScaledVector(b.axis[1], y / b.half.y)
        .addScaledVector(b.axis[2], z / b.half.z);
      if (n.lengthSq() < 1e-9) n.copy(b.axis[1]);
      else n.normalize();
      const hit =
        (f.v.x - b.v.x) * n.x + (f.v.y - b.v.y) * n.y + (f.v.z - b.v.z) * n.z;
      if (hit < 0) {
        f.v.x -= n.x * hit;
        f.v.y -= n.y * hit;
        f.v.z -= n.z * hit;
      }
    }
  }
}
