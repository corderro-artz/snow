import { test, expect } from "@playwright/test";
test("missing middle pose is skipped on next tap", async ({ page }) => {
  await page.route("**/keepsake.json", async (route) => {
    const d = await (await route.fetch()).json();
    delete d.wardrobe; d.states = d.states.slice(0, 3);
    d.states[1].model = "models/missing.glb";
    await route.fulfill({ json: d });
  });
  await page.goto("./");
  const root = page.locator("#globe");
  await expect(root).toHaveAttribute("data-ready", "true");
  const first = await root.getAttribute("data-pose");
  await page.getByRole("button", { name: "Snowglobe settings" }).click();
  await page.locator("#pose").click();
  await expect(page.locator("#hint")).toContainText("previous pose");
  await page.locator("#pose").click();
  await expect(root).not.toHaveAttribute("data-pose", first!);
});
test("quiet mode is event-rendered, not a stationary animation loop", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let frames = 0;
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) =>
      original((t) => {
        frames++;
        cb(t);
      });
    Object.defineProperty(window, "qaFrameCount", { get: () => frames });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await expect(page.locator("#globe")).toHaveAttribute("data-ready", "true");
  const get = () => page.evaluate(() => Reflect.get(window, "qaFrameCount"));
  const before = await get();
  await page.waitForTimeout(400);
  expect((await get()) - before).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "Snowglobe settings" }).click();
  await page.locator("#pose").click();
  await expect(page.locator("#globe")).toHaveAttribute("data-render", "webgl");
});
test("a model tap changes the visible pose through raycasting", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  const root = page.locator("#globe");
  await expect(root).toHaveAttribute("data-ready", "true");
  const first = await root.getAttribute("data-pose");
  await page.locator("#scene").click({ position: { x: 195, y: 421 } });
  await expect(root).not.toHaveAttribute("data-pose", first!);
});
test("linear acceleration alone is shake-only, not a false tilt success", async ({
  page,
}) => {
  await page.addInitScript(() => {
    for (const e of [DeviceMotionEvent, DeviceOrientationEvent])
      Object.defineProperty(e, "requestPermission", {
        value: async () => "granted",
      });
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Snowglobe settings" }).click();
  await page.getByRole("button", { name: "Enable tilt" }).click();
  await page.evaluate(() =>
    window.dispatchEvent(
      new DeviceMotionEvent("devicemotion", {
        acceleration: { x: 19, y: 0, z: 0 },
      }),
    ),
  );
  await expect(page.locator("#globe")).toHaveAttribute("data-motion", "shake", {
    timeout: 6500,
  });
  await expect(page.locator("#hint")).toContainText("drag to tilt");
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-last-stir",
    "motion",
  );
});
