import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
const sizes = [
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "landscape", width: 844, height: 390 },
  { name: "desktop", width: 1280, height: 800 },
];
const capture = async (page: Page, name: string) => {
  if (process.env.SNOW_CAPTURE) {
    const dir = path.resolve(".qa");
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({
      path: path.join(dir, name + ".png"),
      animations: "disabled",
    });
  }
};
async function open(page: Page) {
  await page.goto("./");
  await expect(page.locator("#globe")).toHaveAttribute("data-ready", "true");
}
async function settings(page: Page) {
  await page.getByRole("button", { name: "Snowglobe settings" }).click();
  await expect(page.locator("#settings-panel")).toBeVisible();
}
for (const s of sizes)
  test(
    s.name + " renders the artwork and accessible compact menu",
    async ({ page }) => {
      const bad: string[] = [];
      page.on("pageerror", (e) => bad.push(e.message));
      page.on("response", (r) => {
        if (r.status() >= 400) bad.push(r.url());
      });
      await page.setViewportSize({ width: s.width, height: s.height });
      await open(page);
      const root = page.locator("#globe");
      await expect(root).toHaveAttribute("data-render", "webgl");
      await expect(root).toHaveAttribute("data-pose", /.+/);
      await expect(page.locator("#settings-panel")).toBeHidden();
      await expect(page.locator("main > :not(.settings) h1")).toHaveCount(0);
      await expect(page.locator("dialog")).toHaveCount(0);
      await capture(page, s.name);
      await settings(page);
      await capture(page, s.name + "-menu");
      const start = await root.getAttribute("data-pose");
      await page.locator("#pose").click();
      await expect(root).not.toHaveAttribute("data-pose", start!);
      await page.getByRole("button", { name: "Stir snow" }).click();
      await expect(root).toHaveAttribute("data-last-stir", "button");
      const box = await page.locator("#settings-panel").boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(s.width + 0.5);
      expect(box!.y + box!.height).toBeLessThanOrEqual(s.height + 0.5);
      await page.keyboard.press("Escape");
      await expect(page.locator("#settings-panel")).toBeHidden();
      await expect(
        page.getByRole("button", { name: "Snowglobe settings" }),
      ).toBeFocused();
      expect(bad).toEqual([]);
    },
  );
test("desktop drag on the canvas, no hidden letter after double tap", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.mouse.move(160, 430);
  await page.mouse.down();
  await page.mouse.move(260, 480, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-last-input",
    "drag",
  );
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-drag-mode",
    "desktop",
  );
  await page
    .locator("#scene")
    .dblclick({ position: { x: 180, y: 360 }, delay: 50 });
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(page.locator("#settings-panel")).toBeHidden();
});
test("tilt tap permission, screen orientation and shake are wired", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(DeviceOrientationEvent, "requestPermission", {
      value: async () => "granted",
    });
    Object.defineProperty(DeviceMotionEvent, "requestPermission", {
      value: async () => "granted",
    });
    Object.defineProperty(screen.orientation, "angle", {
      get: () => 90,
      configurable: true,
    });
  });
  await open(page);
  await settings(page);
  await page.getByRole("button", { name: "Enable tilt" }).click();
  await page.evaluate(() =>
    window.dispatchEvent(
      new DeviceOrientationEvent("deviceorientation", { beta: 90, gamma: 0 }),
    ),
  );
  await expect(page.locator("#globe")).toHaveAttribute("data-motion", "on");
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-gravity",
    /^1\.00,[-]?0\.00,[-]?0\.00$/,
  );
  await page.evaluate(() =>
    window.dispatchEvent(
      new DeviceMotionEvent("devicemotion", {
        acceleration: { x: 20, y: 1, z: 1 },
      }),
    ),
  );
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-last-stir",
    "motion",
  );
  await page.getByRole("button", { name: "Tilt on" }).click();
  await expect(page.locator("#globe")).toHaveAttribute("data-motion", "off");
});
test("permission denial retains usable touch artwork", async ({ page }) => {
  await page.addInitScript(() => {
    for (const e of [DeviceOrientationEvent, DeviceMotionEvent])
      Object.defineProperty(e, "requestPermission", {
        value: async () => "denied",
      });
  });
  await open(page);
  await settings(page);
  await page.getByRole("button", { name: "Enable tilt" }).click();
  await expect(page.locator("#hint")).toContainText("Drag to tilt");
  const before=await page.locator("#globe").getAttribute("data-pose");
  await page.locator("#pose").click();
  await expect(page.locator("#globe")).not.toHaveAttribute("data-pose",before!);
});
test("reduced motion keeps menu/look controls without simulated stirring", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await settings(page);
  await expect(page.getByRole("button", { name: "Stir snow" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Still mode" })).toBeDisabled();
  await page.locator("#pose").click();
  await expect(page.getByRole("button", { name: "Rose dusk" })).toBeEnabled();
});
test("WebGL unavailable still displays ornament and wallpaper controls", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (...args: any[]) {
      if (String(args[0]).includes("webgl")) return null;
      return (get as Function).apply(this, args);
    } as typeof get;
  });
  await open(page);
  await expect(page.locator("#globe")).toHaveAttribute("data-render", "still");
  await expect(page.locator("img.still-art")).toBeVisible();
  await settings(page);
  await page.getByRole("button", { name: "Rose dusk" }).click();
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-wallpaper",
    "rose",
  );
});
test("a missing replacement pose does not erase the visible character", async ({
  page,
}) => {
  await page.route("**/keepsake.json", async (route) => {
    const data = await (await route.fetch()).json();
    delete data.wardrobe;data.states[1].model = "models/missing.glb";
    await route.fulfill({ json: data });
  });
  await open(page);
  await settings(page);
  const start = await page.locator("#globe").getAttribute("data-pose");
  await page.locator("#pose").click();
  await expect(page.locator("#hint")).toContainText("previous pose");
  await expect(page.locator("#globe")).toHaveAttribute("data-pose", start!);
});
