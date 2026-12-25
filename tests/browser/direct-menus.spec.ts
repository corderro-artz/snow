import { expect, test, type Page } from "@playwright/test";

const modes = [
  ["wardrobe", "#closet", "Wardrobe"],
  ["goodies", "#goodies", "Box of goodies"],
  ["settings", "#globe-settings", "Settings"],
] as const;
const trigger = (p: Page, id: string) => p.locator("#" + id + "-toggle");
const panel = (p: Page) => p.locator("#settings-panel");
const ready = async (p: Page) => {
  await p.goto("./");
  await expect(p.locator("#globe")).toHaveAttribute("data-ready", "true");
  await expect(trigger(p, "goodies")).toBeEnabled();
};
const unique = async (p: Page, active: string | null) => {
  for (const [id, section] of modes) {
    await expect(trigger(p, id)).toHaveAttribute(
      "aria-expanded",
      String(id === active),
    );
    if (id === active) await expect(p.locator(section)).toBeVisible();
    else await expect(p.locator(section)).toBeHidden();
  }
  if (active) await expect(panel(p)).toBeVisible();
  else await expect(panel(p)).toBeHidden();
};

test.use({ reducedMotion: "reduce" });
test("three direct scene actions open only their own content, dismiss and restore keyboard focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await unique(page, null);
  await expect(page.locator(".scene-tools button")).toHaveCount(3);
  await expect(page.locator("#settings-modes")).toHaveCount(0);
  for (const [id, , title] of modes) {
    await trigger(page, id).focus();
    await page.keyboard.press("Enter");
    await unique(page, id);
    await expect(page.locator("#panel-title")).toHaveText(title);
    await expect(page.locator("#settings-close")).toBeFocused();
    await page.keyboard.press("Escape");
    await unique(page, null);
    await expect(trigger(page, id)).toBeFocused();
  }
  await trigger(page, "wardrobe").click();
  await trigger(page, "goodies").click();
  await unique(page, "goodies");
  await trigger(page, "settings").click();
  await unique(page, "settings");
  await trigger(page, "settings").click();
  await unique(page, null);
  await trigger(page, "wardrobe").click();
  const look = await page.locator("#globe").getAttribute("data-pose");
  await page.mouse.click(195, 300);
  await unique(page, null);
  await expect(page.locator("#globe")).toHaveAttribute("data-pose", look!);
  await expect(trigger(page, "wardrobe")).toBeFocused();
});

test("compact portrait and landscape direct panels keep quiet props visible and selections mounted", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await trigger(page, "goodies").click();
  for (const id of ["hot-coffee", "iced-coffee", "wool-ball", "almond-bar"]) {
    const b = page.locator('[data-goodie="' + id + '"]');
    await b.click();
    await expect(b).toHaveAttribute("aria-busy", "false");
  }
  const c = page.locator("#scene");
  const all = "almond-bar,hot-coffee,iced-coffee,wool-ball";
  await expect(c).toHaveAttribute("data-goodies", all);
  for (const [name, w, h] of [
    ["phone", 390, 844],
    ["small", 320, 568],
    ["landscape", 844, 390],
    ["tablet", 820, 1180],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const [id, , title] of [modes[1], modes[0], modes[2]]) {
      if ((await trigger(page, id).getAttribute("aria-expanded")) !== "true")
        await trigger(page, id).click();
      await unique(page, id);
      await expect(page.locator("#panel-title")).toHaveText(title);
      const box = (await panel(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(w + 0.5);
      expect(box.y + box.height).toBeLessThanOrEqual(h + 0.5);
      for (const [mode] of modes) {
        const b = (await trigger(page, mode).boundingBox())!;
        expect(b.width).toBeGreaterThanOrEqual(44);
        expect(b.height).toBeGreaterThanOrEqual(44);
        expect(b.y + b.height).toBeLessThan(box.y);
      }
      await expect(c).toHaveAttribute("data-goodies", all);
      await page.screenshot({
        path: info.outputPath(name + "-" + id + ".png"),
      });
      await page.locator("#settings-close").click();
      await unique(page, null);
    }
  }
  await page.screenshot({ path: info.outputPath("all-props-closed.png") });
});
