import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
const boot = async (p: Page, w = 390, h = 844, quiet = false) => {
  await p.addInitScript(() => {
    for (const e of [DeviceOrientationEvent, DeviceMotionEvent])
      Object.defineProperty(e, "requestPermission", {
        value: async () => "granted",
      });
    Object.defineProperty(screen.orientation, "angle", {
      get: () => 0,
      configurable: true,
    });
  });
  await p.emulateMedia({ reducedMotion: quiet ? "reduce" : "no-preference" });
  await p.setViewportSize({ width: w, height: h });
  await p.goto("./");
  await expect(p.locator("#globe")).toHaveAttribute("data-ready", "true", {
    timeout: 10000,
  });
};
const open = async (p: Page) => p.locator("#settings-toggle").click();
const close = async (p: Page) => p.keyboard.press("Escape");
const tune = async (p: Page) => {
  if ((await p.locator("#motion-tuning").getAttribute("open")) === null)
    await p.locator("#motion-tuning summary").click();
};
const set = async (p: Page, key: string, n: number) =>
  p.locator("#response-" + key).fill(String(n));
const numbers = async (p: Page, attr: string) =>
  (await p.locator("#scene").getAttribute(attr))!.split(",").map(Number);
const body = (p: Page) => numbers(p, "data-body-position");
const bounds = (p: Page) => numbers(p, "data-body-bounds");
const ratio = async (p: Page, axis: number, sign = 1) =>
  (sign * (await body(p))[axis]) / Math.max(0.0001, (await bounds(p))[axis]);
const speed = async (p: Page) =>
  Math.hypot(...(await numbers(p, "data-body-velocity")));
async function tilt(p: Page, beta: number, gamma: number) {
  await p.evaluate(
    ([beta, gamma]) =>
      window.dispatchEvent(
        new DeviceOrientationEvent("deviceorientation", { beta, gamma }),
      ),
    [beta, gamma],
  );
}
async function shake(p: Page, strength: number) {
  await p.evaluate(
    (x) =>
      window.dispatchEvent(
        new DeviceMotionEvent("devicemotion", {
          acceleration: { x, y: 0, z: 0 },
        }),
      ),
    strength,
  );
}
async function shot(p: Page, n: string) {
  if (process.env.SNOW_CAPTURE) {
    fs.mkdirSync(".qa/freefloat", { recursive: true });
    await p.screenshot({ path: ".qa/freefloat/" + n + ".png" });
  }
}
test("free float traverses opposite walls, dwells briefly, returns home, and resumes on input", async ({
  page,
}) => {
  test.setTimeout(90000);
  await boot(page, 844, 390);
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-float-mode",
    "free",
  );
  await open(page);
  await page.locator("#mode-wardrobe").click();
  await page.locator('[data-choice="head-bun"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  await page.locator("#mode-globe").click();
  await tune(page);
  await set(page, "roll", 0);
  await page.locator("#motion").click();
  await tilt(page, 0, 90);
  await close(page);
  await expect
    .poll(() => ratio(page, 0), { timeout: 14000 })
    .toBeGreaterThan(0.88);
  await shot(page, "01-landscape-right");
  await tilt(page, 0, -90);
  await expect
    .poll(() => ratio(page, 0, -1), { timeout: 15000 })
    .toBeGreaterThan(0.88);
  await shot(page, "02-landscape-left");
  // Static held tilt is intentional long enough to reach the wall, then lets go.
  await shot(page, "03-local-rest");
  await expect(page.locator("#scene")).toHaveAttribute(
    "data-float-phase",
    "returning",
    { timeout: 14000 },
  );
  const returning = await body(page);
  expect(returning[0]).toBeLessThan(-0.3);
  // Interrupt the automatic spring in-stream with renewed tilt.
  await tilt(page, 0, 90);
  await expect(page.locator("#scene")).toHaveAttribute(
    "data-float-phase",
    "free",
  );
  await expect
    .poll(() => ratio(page, 0), { timeout: 12000 })
    .toBeGreaterThan(0.85);
  await shot(page, "03a-return-interrupted");
  await open(page);
  await page.locator("#motion").click();
  await close(page);
  await expect
    .poll(async () => Math.abs((await body(page))[0]), { timeout: 17000 })
    .toBeLessThan(0.12);
  await shot(page, "03b-auto-home");
  // The selectable center-orbit option engages immediately on switching from the edge.
  await open(page);
  await page.locator("#motion").click();
  await tilt(page, 0, -90);
  await close(page);
  await expect
    .poll(() => ratio(page, 0, -1), { timeout: 12000 })
    .toBeGreaterThan(0.85);
  await open(page);
  await page.locator("#float-center").click();
  await page.locator("#motion").click();
  await close(page);
  await expect
    .poll(async () => Math.abs((await body(page))[0]), { timeout: 12000 })
    .toBeLessThan(0.12);
  await shot(page, "04-center-orbit");
});
test("tall hairstyle traverses portrait top/bottom without clipping, including resize while moving", async ({
  page,
}) => {
  test.setTimeout(65000);
  await boot(page);
  await open(page);
  await page.locator("#mode-wardrobe").click();
  await page.locator('[data-choice="head-space-buns"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  await page.locator("#mode-globe").click();
  await tune(page);
  await set(page, "roll", 0);
  await page.locator("#motion").click();
  await tilt(page, -90, 0);
  await close(page);
  await expect
    .poll(() => ratio(page, 1), { timeout: 10000 })
    .toBeGreaterThan(0.9);
  await shot(page, "05-phone-top");
  await tilt(page, 90, 0);
  await expect
    .poll(() => ratio(page, 1, -1), { timeout: 12000 })
    .toBeGreaterThan(0.9);
  await shot(page, "06-phone-bottom");
  await page.setViewportSize({ width: 820, height: 1180 });
  await tilt(page, 0, 90);
  await expect
    .poll(() => ratio(page, 0), { timeout: 12000 })
    .toBeGreaterThan(0.87);
  await shot(page, "07-tablet-side");
  for (let i = 0; i < 3; i++)
    expect(Math.abs((await body(page))[i])).toBeLessThanOrEqual(
      (await bounds(page))[i] + 0.0003,
    );
});
test("sensitivity sliders persist, respond to keyboard, reset, and keep the menu usable", async ({
  page,
}) => {
  await boot(page, 390, 844, true);
  await open(page);
  await page.locator("#float-center").click();
  await tune(page);
  for (const [k, v] of [
    ["tilt", 145],
    ["shake", 0],
    ["drag", 65],
    ["roll", 200],
  ] as const)
    await set(page, k, v);
  await page.locator("#response-drag").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#response-drag")).toHaveValue("70");
  await shot(page, "08-mobile-tuning");
  await page.reload();
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-float-mode",
    "center",
  );
  await open(page);
  await tune(page);
  for (const [k, v] of [
    ["tilt", 145],
    ["shake", 0],
    ["drag", 70],
    ["roll", 200],
  ] as const)
    await expect(page.locator("#response-" + k)).toHaveValue(String(v));
  for (const [w, h, name] of [
    [1280, 800, "desktop"],
    [820, 1180, "tablet"],
    [844, 390, "landscape"],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    const box = (await page.locator("#settings-panel").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(w + 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(h + 0.5);
    await page.locator("#response-roll").scrollIntoViewIfNeeded();
    await shot(page, "09-" + name + "-tuning");
  }
  await page.locator("#reset").click();
  await expect(page.locator("#float-free")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const k of ["tilt", "shake", "drag", "roll"])
    await expect(page.locator("#response-" + k)).toHaveValue("100");
});
test("actual browser sensor and pointer sensitivity gates produce real movement rather than label-only changes", async ({
  page,
}) => {
  test.setTimeout(65000);
  await boot(page, 1024, 600);
  await open(page);
  await tune(page);
  await set(page, "tilt", 0);
  await set(page, "shake", 0);
  await set(page, "drag", 0);
  await set(page, "roll", 0);
  await page.locator("#motion").click();
  await tilt(page, 0, 90);
  await shake(page, 20);
  await close(page);
  expect(
    await page.locator("#globe").getAttribute("data-last-stir"),
  ).toBeNull();
  const initial = await body(page);
  await page.waitForTimeout(500);
  expect(Math.abs((await body(page))[0] - initial[0])).toBeLessThan(0.03);
  await open(page);
  await set(page, "tilt", 200);
  await set(page, "shake", 200);
  await shake(page, 9);
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-last-stir",
    "motion",
  );
  await close(page);
  await expect
    .poll(() => ratio(page, 0), { timeout: 8500 })
    .toBeGreaterThan(0.7);
  expect(
    Number(await page.locator("#scene").getAttribute("data-roll-velocity")),
  ).toBeLessThan(0.01);
  // Wait for the automatic home so zero-pointer sensitivity is not confused with the return animation.
  await open(page);
  await page.locator("#motion").click();
  await close(page);
  await expect(page.locator("#scene")).toHaveAttribute(
    "data-float-phase",
    "idle",
    { timeout: 20000 },
  );
  const rest = await body(page);
  const drag = async (hold = false) => {
    await page.mouse.move(580, 330);
    await page.mouse.down();
    await page.mouse.move(50, 330, { steps: 9 });
    if (!hold) await page.mouse.up();
  };
  await drag();
  await page.waitForTimeout(350);
  expect(Math.abs((await body(page))[0] - rest[0])).toBeLessThan(0.085);
  await open(page);
  await set(page, "drag", 200);
  await close(page);
  await drag(true);
  await expect
    .poll(async () => rest[0] - (await body(page))[0], { timeout: 6500 })
    .toBeGreaterThan(0.5);
  await shot(page, "10-strong-desktop-drag");
  await page.waitForTimeout(5600);
  await expect(page.locator("#scene")).toHaveAttribute(
    "data-float-phase",
    "free",
  );
  expect(await ratio(page, 0, -1)).toBeGreaterThan(0.75);
  await shot(page, "11-held-desktop-drag");
  await page.mouse.up();
  await expect(page.locator("#scene")).toHaveAttribute(
    "data-float-phase",
    "free",
  );
  await expect(page.locator("#scene")).toHaveAttribute(
    "data-float-phase",
    "returning",
    { timeout: 14000 },
  );
  await expect
    .poll(async () => Math.abs((await body(page))[0]), { timeout: 12000 })
    .toBeLessThan(0.1);
});
