import { expect, test } from "vitest";
import { repel, vec } from "../src/physics";
test("approximate figure surface keeps flakes outside and deflects inward velocity", () => {
  const f = { p: vec(0.15, 0, 0), v: vec(-2, 0.2, 0) };
  repel(f, vec(), vec(0.2, 0.4, 0.13));
  expect(f.p.x).toBeCloseTo(0.2);
  expect(f.v.x).toBeGreaterThan(0);
  expect(f.v.y).toBe(0.2);
});
test("particle at exact figure center is lifted rather than producing NaN", () => {
  const f = { p: vec(), v: vec() };
  repel(f, vec(), vec(0.1, 0.3, 0.08));
  expect(f.p).toEqual(vec(0, 0.3, 0));
});
