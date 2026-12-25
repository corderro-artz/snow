import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import { createHash } from "node:crypto";
const open = async (p: Page) => p.locator("#settings-toggle").click();
const cat = async (p: Page, s: string) =>
  p.locator('[data-slot="' + s + '"]').click();
async function choose(p: Page, k: string, id: string) {
  await p.locator('[data-choice="' + k + "-" + id + '"]').click();
  await expect(p.locator("#closet")).toHaveAttribute("aria-busy", "false");
}
async function frame(p: Page, n: string) {
  if (process.env.SNOW_CAPTURE) {
    fs.mkdirSync(".qa/live-verified", { recursive: true });
    await p.screenshot({ path: ".qa/live-verified/" + n + ".png" });
  }
}
const key = (p: Page) => p.locator("#globe").getAttribute("data-pose");
const rot = async (p: Page) =>
  (await p.locator("#scene").getAttribute("data-rotation"))!
    .split(",")
    .map(Number);
const angle = async (p: Page) =>
  2 * Math.acos(Math.min(1, Math.abs((await rot(p))[3])));
test("real free roll defaults on, visibly tumbles across axes, remains bounded after resize, and settles", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("./");
  await expect(page.locator("#globe")).toHaveAttribute("data-ready", "true");
  await expect(page.locator("#scene")).toHaveAttribute(
    "data-roll-resting",
    "true",
  );
  await frame(page, "01-original");
  await open(page);
  await expect(page.locator("#free-roll")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.locator("#stir").click();
  await page.keyboard.press("Escape");
  await expect.poll(() => angle(page), { timeout: 6000 }).toBeGreaterThan(1.05);
  const r = await rot(page);
  expect(
    r.slice(0, 3).filter((x) => Math.abs(x) > 0.03).length,
  ).toBeGreaterThanOrEqual(2);
  await frame(page, "02-tumbling-portrait");
  await expect.poll(() => angle(page), { timeout: 6000 }).toBeGreaterThan(2.5);
  await frame(page, "02b-deep-tumble");
  await page.setViewportSize({ width: 844, height: 390 });
  await frame(page, "03-tumbling-landscape");
  await expect.poll(() => angle(page), { timeout: 22000 }).toBeLessThan(0.045);
  await expect(page.locator("#scene")).toHaveAttribute(
    "data-roll-resting",
    "true",
    { timeout: 8000 },
  );
  await frame(page, "04-settled");
  await open(page);
  await page.locator("#free-roll").focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#free-roll")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.locator("#stir").click();
  await page.keyboard.press("Escape");
  await expect.poll(() => angle(page)).toBeLessThan(0.04);
  await page.reload();
  await expect(page.locator("#globe")).toHaveAttribute("data-ready", "true");
  await open(page);
  await expect(page.locator("#free-roll")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("#free-roll")).toBeDisabled();
});
test("four new native wardrobe pieces plus separately optional glasses, original heart reset and preserved prefs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await expect(page.locator("#globe")).toHaveAttribute("data-ready", "true");
  expect(await key(page)).toMatch(/^straight\|heart\|jeans\|/);
  await open(page);
  await page.locator("#mode-wardrobe").click();
  await cat(page, "head");
  await choose(page, "glasses", "glasses");
  await cat(page, "top");
  await choose(page, "top", "rose-print-long");
  await cat(page, "bottom");
  await choose(page, "bottom", "light-wash-classic");
  await page.keyboard.press("Escape");
  const saved = await key(page);
  expect(saved).toMatch(/rose-print-long\|light-wash-classic.*\|glasses$/);
  await frame(page, "05-floral-jeans-glasses");
  await page.reload();
  await expect(page.locator("#globe")).toHaveAttribute("data-pose", saved!);
  await open(page);
  await page.locator("#mode-wardrobe").click();
  await cat(page, "top");
  await choose(page, "top", "gray-cold-shoulder");
  await cat(page, "bottom");
  await choose(page, "bottom", "heather-gray-shorts");
  await page.keyboard.press("Escape");
  await frame(page, "06-gray-cold-shoulder-shorts");
  await open(page);
  await cat(page, "head");
  await choose(page, "glasses", "none");
  await expect(page.locator("#globe")).not.toHaveAttribute(
    "data-pose",
    /\|glasses$/,
  );
  await frame(page, "07-glasses-control");
  await page.locator("#mode-globe").click();
  await page.locator("#reset").click();
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-pose",
    /^straight\|heart\|jeans\|/,
  );
  expect(await key(page)).not.toMatch(/\|glasses$/);
  await page.keyboard.press("Escape");
  await frame(page, "08-reset-heart");
});
