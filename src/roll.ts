import { Quaternion, Vector3, Matrix4 } from "three";
import type { V } from "./physics";
const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0);
const MAX_SPEED = 11.5;
/** Screen-world angular velocity and a unit quaternion; no Euler angle singularity. */
export class FreeRoll {
  readonly q = new Quaternion();
  readonly omega = new Vector3();
  private active = 0;
  private delta = new Quaternion();
  private axis = new Vector3();
  private torque = new Vector3();
  private target = new Vector3(0, -0.72, -0.65);
  private matrix = new Matrix4();
  private bounds = new Vector3();
  kick(x: number, y: number, z: number, hold = 0.8) {
    if (![x, y, z, hold].every(Number.isFinite)) return;
    this.omega.add(this.torque.set(x, y, z));
    this.omega.clampLength(0, MAX_SPEED);
    this.active = Math.max(this.active, hold);
  }
  observeGravity(next: V, enabled: boolean, gain = 1) {
    gain = Number.isFinite(gain) ? Math.max(0, Math.min(4, gain)) : 0;
    enabled = enabled && gain > 0;
    const dir = this.axis.set(next.x, next.y, next.z);
    if (
      dir.lengthSq() < 0.015 ||
      ![next.x, next.y, next.z].every(Number.isFinite)
    )
      return;
    dir.normalize();
    const old = this.target;
    old.normalize();
    const dot = Math.max(-1, Math.min(1, old.dot(dir)));
    const a = Math.acos(dot);
    // Preserve sub-threshold turns until they accumulate; deliberate slow 60Hz movement must not be filtered away.
    if (enabled && a <= 0.018) return;
    const axis = this.torque.crossVectors(old, dir);
    if (enabled) {
      if (axis.lengthSq() < 0.000001)
        axis.crossVectors(old, Math.abs(old.x) < 0.8 ? X : Y);
      axis.normalize().multiplyScalar(Math.min(a * 6.5 * gain, 9));
      this.kick(axis.x, axis.y, axis.z, 0.72);
    }
    old.copy(dir);
  }
  step(dt: number, enabled: boolean) {
    this.active = Math.max(0, this.active - dt);
    if (!enabled) this.active = 0;
    if (this.active > 0) this.omega.multiplyScalar(Math.exp(-0.82 * dt));
    else {
      // Shortest-arc critically damped spring to the front-facing, upright resting quaternion.
      // q and -q represent the same orientation; choose the sign with nonnegative w.
      const sign = this.q.w < 0 ? -1 : 1;
      const sx = this.q.x * sign,
        sy = this.q.y * sign,
        sz = this.q.z * sign;
      const n = Math.hypot(sx, sy, sz);
      const angle = 2 * Math.atan2(n, Math.abs(this.q.w));
      if (n > 1e-9) {
        const gain = (-7.5 * angle * dt) / n;
        this.omega.add(this.torque.set(sx * gain, sy * gain, sz * gain));
      }
      this.omega.multiplyScalar(Math.exp(-5.6 * dt));
    }
    const speed = this.omega.clampLength(0, MAX_SPEED).length();
    if (speed > 1e-10) {
      this.axis.copy(this.omega).multiplyScalar(1 / speed);
      this.delta.setFromAxisAngle(this.axis, speed * dt);
      this.q.premultiply(this.delta).normalize();
    }
  }
  reset() {
    this.active = 0;
    this.omega.set(0, 0, 0);
    this.q.identity();
  }
  get resting() {
    return 1 - Math.abs(this.q.w) < 0.00002 && this.omega.lengthSq() < 0.001;
  }
  /** Exact oriented enclosing box extents for the same quaternion used by the renderer. */
  halfExtents(shape: V) {
    this.matrix.makeRotationFromQuaternion(this.q);
    const e = this.matrix.elements;
    const x = shape.x * 0.5,
      y = shape.y * 0.5,
      z = shape.z * 0.5;
    return this.bounds.set(
      Math.abs(e[0]) * x + Math.abs(e[4]) * y + Math.abs(e[8]) * z,
      Math.abs(e[1]) * x + Math.abs(e[5]) * y + Math.abs(e[9]) * z,
      Math.abs(e[2]) * x + Math.abs(e[6]) * y + Math.abs(e[10]) * z,
    );
  }
}
