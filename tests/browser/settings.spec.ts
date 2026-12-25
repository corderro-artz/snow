import { test, expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
const state = async (page: Page) => {
  await page.goto("./");
  await expect(page.locator("#globe")).toHaveAttribute("data-ready", "true");
};
const show = async (page: Page) => {
  await page.getByRole("button", { name: "Snowglobe settings" }).click();
  await expect(page.locator("#settings-panel")).toBeVisible();
};
const shot = async (page: Page, name: string) => {
  if (process.env.SNOW_CAPTURE) {
    const dir = path.resolve(".qa/wallpapers");
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, name + ".png") });
  }
};
test("menu controls real frame count, ground, colors and persistence", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await state(page);
  const c = page.locator("#scene"),
    root = page.locator("#globe");
  await expect(c).toHaveAttribute("data-snow-count", "1000");
  await expect(root).toHaveAttribute("data-palette", "mixed");
  await show(page);
  await page.locator("#snow").fill("0");
  await expect(c).toHaveAttribute("data-snow-count", "0");
  await expect(page.locator("#snow")).toHaveAttribute("max", "2400");
  await page.locator("#snow").fill("2400");
  await expect(c).toHaveAttribute("data-snow-count", "2400");
  await page.locator("#snow").fill("300");
  await page.locator("#ground").fill("15");
  await expect(page.locator("#ground-value")).toHaveText("15%");
  await page.getByRole("button", { name: "Pale pink" }).click();
  await expect(root).toHaveAttribute("data-palette", "pink");
  await page.locator("#custom-color").fill("#aaffcc");
  await expect(root).toHaveAttribute("data-palette", "custom");
  await page.getByRole("button", { name: "Rose dusk" }).click();
  await expect(root).toHaveAttribute("data-wallpaper", "rose");
  await page.mouse.click(4, 300);
  await expect(page.locator("#settings-panel")).toBeHidden();
  await page.reload();
  await expect(root).toHaveAttribute("data-ready", "true");
  await expect(root).toHaveAttribute("data-wallpaper", "rose");
  await expect(root).toHaveAttribute("data-palette", "custom");
  await expect(c).toHaveAttribute("data-snow-count", "300");
  await show(page);
  await expect(page.locator("#ground-value")).toHaveText("15%");
  await expect(page.locator("#custom-color")).toHaveValue("#aaffcc");
  await page.getByRole("button", { name: "Reset to original" }).click();
  await expect(root).toHaveAttribute("data-palette", "mixed");
  await expect(c).toHaveAttribute("data-snow-count", "1000");
});
test("older explicit density survives upgrade, and the raised maximum survives reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    if (sessionStorage.getItem("legacy-density")) return;
    localStorage.setItem("snowglobe.settings.v2", JSON.stringify({ snow: 600 }));
    sessionStorage.setItem("legacy-density", "1");
  });
  await state(page);
  const c = page.locator("#scene");
  await expect(c).toHaveAttribute("data-snow-count", "600");
  await show(page);
  await page.locator("#snow").fill("2400");
  await expect(c).toHaveAttribute("data-snow-count", "2400");
  await page.reload();
  await expect(page.locator("#globe")).toHaveAttribute("data-ready", "true");
  await expect(c).toHaveAttribute("data-snow-count", "2400");
  await show(page);
  await expect(page.locator("#snow")).toHaveValue("2400");
  await page.getByRole("button", { name: "Reset to original" }).click();
  await expect(c).toHaveAttribute("data-snow-count", "1000");
});
test("five wallpapers and four snow palettes yield distinct visible still frames", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await state(page);
  const h = new Set<string>();
  for (const n of [
    "Midnight aurora",
    "Icy frost",
    "Rose dusk",
    "Evergreen winter",
    "Warm bokeh",
  ]) {
    await show(page);
    await page.getByRole("button", { name: n }).click();
    await page.keyboard.press("Escape");
    await page.mouse.move(1, 1);
    h.add(
      createHash("sha256")
        .update(await page.screenshot())
        .digest("hex"),
    );
    await shot(page, n.replaceAll(" ", "-"));
  }
  expect(h.size).toBe(5);
  const hues = new Set<string>();
  for (const n of [
    "Mixed white, pink and blue",
    "White",
    "Pale pink",
    "Pale blue",
  ]) {
    await show(page);
    await page.getByRole("button", { name: n, exact: true }).click();
    await page.keyboard.press("Escape");
    await page.mouse.move(1, 1);
    hues.add(
      createHash("sha256")
        .update(await page.screenshot())
        .digest("hex"),
    );
  }
  expect(hues.size).toBe(4);
});
test("published manifest and UI omit all note/greeting content", async ({
  page,
}) => {
  await state(page);
  const manifest = await (await page.request.get("keepsake.json")).json();
  expect(Object.keys(manifest).sort()).toEqual(["assetLabel", "goodies", "states", "wardrobe"]);
  expect(
    await page
      .locator("#globe")
      .locator("header,footer,dialog,#readout")
      .count(),
  ).toBe(0);
  await expect(
    page.getByRole("button", { name: "Snowglobe settings" }),
  ).toBeVisible();
});
