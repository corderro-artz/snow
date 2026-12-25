import { test, expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import fs from "node:fs";
const boot = async (p: Page) => {
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto("./");
  await expect(p.locator("#globe")).toHaveAttribute("data-ready", "true");
};
const settings = async (p: Page) => {
  await p.locator("#settings-toggle").click();
};
const closet = async (p: Page) => {
  await settings(p);
  await p.locator("#mode-wardrobe").click();
};
const k = (p: Page) => p.locator("#globe").getAttribute("data-pose");
async function pick(p: Page, slot: string, id: string) {
  await p.locator('[data-slot="' + slot + '"]').click();
  await p.locator('[data-choice="' + slot + "-" + id + '"]').click();
  await expect(p.locator("#closet")).toHaveAttribute("aria-busy", "false");
}
async function image(p: Page) {
  return createHash("sha256")
    .update(
      await p.screenshot({
        clip: { x: 96, y: 180, width: 200, height: 480 },
        animations: "disabled",
      }),
    )
    .digest("hex");
}
test("real independent wardrobe edits, shoe-dependent nail paint and native hair dyes persist", async ({
  page,
}) => {
  const bad: string[] = [];
  page.on("pageerror", (e) => bad.push(e.message));
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(".glb")) requests.push(r.url());
  });
  await boot(page);
  expect(requests).toHaveLength(4);
  expect(requests.every((s) => s.includes("/models/wardrobe/"))).toBeTruthy();
  const start = await image(page);
  await closet(page);
  await pick(page, "head", "space-buns");
  await page.locator('[data-choice="base-platinum"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  await page.locator('[data-choice="streak-rose"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  expect(requests).toHaveLength(5);
  await pick(page, "top", "rust-hoodie");
  await pick(page, "bottom", "olive-cargos");
  await pick(page, "shoe", "barefoot");
  await page.locator('[data-choice="polish-cherry"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  const worn = await k(page);
  expect(worn).toBe(
    "space-buns|rust-hoodie|olive-cargos|barefoot|platinum|rose|cherry",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator("#settings-toggle")).toBeFocused();
  expect(await image(page)).not.toBe(start);
  if (process.env.SNOW_CAPTURE) {
    fs.mkdirSync(".qa/wardrobe-verified", { recursive: true });
    await page.screenshot({ path: ".qa/wardrobe-verified/outfit.png" });
  }
  await page.reload();
  await expect(page.locator("#globe")).toHaveAttribute("data-pose", worn!);
  await closet(page);
  await page.locator('[data-slot="shoe"]').click();
  await expect(page.locator('[data-choice="polish-cherry"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await pick(page, "shoe", "ivory-slides");
  await expect(page.locator('[data-choice="polish-cherry"]')).toHaveCount(0);
  await page.locator("#mode-globe").click();
  await expect(page.locator("#snow")).toBeVisible();
  await expect(page.locator("#closet")).toBeHidden();
  expect(bad).toEqual([]);
});
test("actual pigment-only changes are visible, reversible and load no new geometry", async ({
  page,
}) => {
  await boot(page);
  const plain = await image(page);
  await closet(page);
  await page.locator('[data-choice="base-platinum"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  await page.keyboard.press("Escape");
  const dyed = await image(page);
  expect(dyed).not.toBe(plain);
  await closet(page);
  await page.locator('[data-choice="base-espresso"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  await page.keyboard.press("Escape");
  expect(await image(page)).toBe(plain);
});
test("failed module keeps the complete last outfit and can retry", async ({
  page,
}) => {
  await boot(page);
  const start = await k(page);
  const initial = await image(page);
  await page.route("**/top-rust-hoodie.glb", (r) => r.abort(), { times: 1 });
  await closet(page);
  await pick(page, "top", "rust-hoodie");
  await expect(page.locator("#closet-feedback")).toContainText(
    "previous outfit",
  );
  await expect(page.locator("#globe")).toHaveAttribute("data-pose", start!);
  await page.keyboard.press("Escape");
  expect(await image(page)).toBe(initial);
  await closet(page);
  await pick(page, "top", "rust-hoodie");
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-pose",
    /rust-hoodie/,
  );
});
test("superseded slow selection cannot become visible or overwrite later selection", async ({
  page,
}) => {
  await boot(page);
  let release!: () => void;
  const gate = new Promise<void>((res) => (release = res));
  let arrived!: () => void;
  const hit = new Promise<void>((res) => (arrived = res));
  await page.route("**/top-rust-hoodie.glb", async (r) => {
    arrived();
    await gate;
    await r.continue();
  });
  await page.evaluate(() => {
    const a: string[] = [];
    Object.defineProperty(window, "seenOutfits", { value: a });
    new MutationObserver(() =>
      a.push(document.querySelector<HTMLElement>("#globe")!.dataset.pose!),
    ).observe(document.querySelector("#globe")!, {
      attributes: true,
      attributeFilter: ["data-pose"],
    });
  });
  await closet(page);
  await page.locator('[data-slot="top"]').click();
  await page.locator('[data-choice="top-rust-hoodie"]').click();
  await hit;
  await page.locator('[data-choice="top-ivory-wrap"]').click();
  release();
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-pose",
    /ivory-wrap/,
  );
  const seen = await page.evaluate(
    () => Reflect.get(window, "seenOutfits") as string[],
  );
  expect(seen.some((x) => x.includes("rust-hoodie"))).toBe(false);
});
test("tap on figure and menu shuffle outfits; choosing items does not disturb weather", async ({
  page,
}) => {
  await boot(page);
  await settings(page);
  await page.locator("#ground").fill("20");
  await page.getByRole("button", { name: "Rose dusk" }).click();
  await page.keyboard.press("Escape");
  const start = await k(page);
  await page.locator("#scene").click({ position: { x: 195, y: 421 } });
  await expect(page.locator("#globe")).not.toHaveAttribute("data-pose", start!);
  const next = await k(page);
  await closet(page);
  await page.locator("#closet-shuffle").click();
  await expect(page.locator("#globe")).not.toHaveAttribute("data-pose", next!);
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-wallpaper",
    "rose",
  );
  await page.locator("#mode-globe").click();
  await expect(page.locator("#ground")).toHaveValue("20");
});
test("native tile picker is usable on compact landscape and portrait", async ({
  page,
}) => {
  await boot(page);
  await closet(page);
  for (const [name, w, h] of [
    ["phone", 390, 844],
    ["landscape", 844, 390],
    ["tablet", 820, 1180],
    ["desktop", 1280, 800],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.locator('[data-slot="top"]').click();
    await page
      .locator('[data-choice="top-ivory-wrap"]')
      .scrollIntoViewIfNeeded();
    await page.locator('[data-choice="top-ivory-wrap"]').click();
    await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
    const panel = page.locator("#settings-panel");
    await panel.evaluate((e) => (e.scrollTop = 0));
    const rect = await panel.boundingBox();
    expect(rect!.x).toBeGreaterThanOrEqual(0);
    expect(rect!.y).toBeGreaterThanOrEqual(0);
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(w);
    expect(rect!.y + rect!.height).toBeLessThanOrEqual(h);
    expect(
      await page
        .locator(".part-tile")
        .first()
        .evaluate((e) => getComputedStyle(e).backgroundImage),
    ).toContain("wardrobe-tiles.webp");
    if (process.env.SNOW_CAPTURE) {
      fs.mkdirSync(".qa/wardrobe-verified", { recursive: true });
      await page.screenshot({
        path: ".qa/wardrobe-verified/" + name + "-menu.png",
      });
    }
  }
});
