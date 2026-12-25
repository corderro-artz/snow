/** Bounded, shallow granular bed. Stacks hold the actual flakes (no extra
 * particles or collider meshes). Only surface grains can slide or lift. */
type Grain = {
  p: { x: number; y: number; z: number };
  v: { x: number; y: number; z: number };
  seed: number;
  settled?: boolean;
  lastSlide?: number;
  restX?: number;
  restY?: number;
  restZ?: number;
};
const FLOOR = -0.986,
  LAYER = 0.009,
  DEPTH = 3,
  Z = 0.45;
const limit = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(v, hi));
export class SnowBed<F extends Grain> {
  count = 0;
  private half = 1;
  private columns = 0;
  private pitch = 0.045;
  private stacks: F[][] = [];
  private start = 0;
  private pass = 0;
  constructor() {
    this.reset(1);
  }
  reset(half: number) {
    this.half = half;
    this.columns = limit(Math.round((2 * half) / 0.045), 4, 192);
    this.pitch = (2 * half) / this.columns;
    this.stacks = Array.from({ length: this.columns * DEPTH }, () => []);
    this.count = 0;
    this.start = 0;
    this.pass = 0;
  }
  private cell(x: number, z: number) {
    return (
      limit(Math.floor((x + this.half) / this.pitch), 0, this.columns - 1) +
      this.columns *
        limit(Math.floor(((z + Z) * DEPTH) / (2 * Z)), 0, DEPTH - 1)
    );
  }
  /** Packing compacts deeper snow without coincident cap layers. */
  private height(n: number) {
    return (n * LAYER) / (1 + (n * LAYER) / 0.55);
  }
  surface(x: number, z: number) {
    return FLOOR + this.height(this.stacks[this.cell(x, z)].length);
  }
  private target(f: F, i: number) {
    const level = this.stacks[i].length - 1,
      col = i % this.columns,
      row = Math.floor(i / this.columns);
    const jitter = (f.seed * 0.7193) % 1,
      jitterZ = (f.seed * 0.4319) % 1;
    const lo = -this.half + col * this.pitch,
      zLo = -Z + (row * 2 * Z) / DEPTH;
    // Preserve landing x/z whenever possible; only relocate grains that slide to another cell.
    f.restX = limit(
      f.p.x,
      lo + this.pitch * (0.08 + 0.12 * jitter),
      lo + this.pitch * (0.82 + 0.1 * jitter),
    );
    f.restZ = limit(
      f.p.z,
      zLo + 0.008 + 0.008 * jitterZ,
      zLo + (2 * Z) / DEPTH - 0.015 + 0.007 * jitterZ,
    );
    f.restY = FLOOR + this.height(level) + 0.002 + 0.0015 * jitter;
  }
  deposit(f: F) {
    const i = this.cell(f.p.x, f.p.z);
    this.stacks[i].push(f);
    this.count++;
    this.target(f, i);
    f.lastSlide = -1;
    f.settled = true;
    f.v.x = f.v.y = f.v.z = 0;
    f.p.y = Math.max(f.p.y, FLOOR);
  }
  /** A single downhill comparison per face, at 24Hz not per airborne flake.
   * The gap needed to flow is proportional to cell width (angle of repose);
   * horizontal gravity and water shear bias the direction of a slide. */
  relax(gx: number, gy: number, gz: number, shear: number) {
    if (!this.count) return;
    const tiltX = limit(gx / Math.max(0.32, -gy), -1.7, 1.7);
    const tiltZ = limit(((gz + 0.65) * 0.42) / Math.max(0.32, -gy), -0.8, 0.8);
    const repose = 0.46 - 0.12 * limit(shear, 0, 1);
    const shift = (from: number, to: number, bias: number, span: number) => {
      const a = this.stacks[from],
        b = this.stacks[to];
      const head = this.height(a.length) - this.height(b.length) + bias * span;
      const margin = span * repose + 0.5 * LAYER;
      const source = head > margin ? a : head < -margin ? b : null;
      if (!source?.length || source[source.length - 1].lastSlide === this.pass)
        return;
      const dest = source === a ? b : a,
        destIndex = source === a ? to : from;
      const f = source.pop()!;
      f.lastSlide = this.pass;
      dest.push(f);
      this.target(f, destIndex);
    };
    // Alternate traversal direction so a symmetrical pile has no persistent handedness.
    const cells = this.stacks.length,
      reversed = (this.pass++ & 1) !== 0;
    for (let j = 0; j < cells; j++) {
      const i = reversed ? cells - j - 1 : j;
      if ((i % this.columns) + 1 < this.columns)
        shift(i, i + 1, tiltX, this.pitch);
      if (i + this.columns < cells)
        shift(i, i + this.columns, tiltZ, (2 * Z) / DEPTH);
    }
  }
  erode(n: number, dx: number, dz: number, lift: number) {
    if (!(n > 0) || !this.count) return;
    let empty = 0;
    const cells = this.stacks.length;
    for (
      let remaining = Math.min(this.count, Math.ceil(n));
      remaining > 0 && empty < cells;
    ) {
      if (this.start >= cells) this.start = 0;
      const bucket = this.stacks[this.start++],
        f = bucket.pop();
      if (!f) {
        empty++;
        continue;
      }
      empty = 0;
      remaining--;
      this.count--;
      f.settled = false;
      const t = f.seed;
      f.v.x = dx + 0.068 * Math.sin(t * 2.17);
      f.v.y = lift * (0.65 + 0.35 * Math.sin(t) ** 2);
      f.v.z = dz + 0.055 * Math.cos(t * 1.37);
    }
  }
}
