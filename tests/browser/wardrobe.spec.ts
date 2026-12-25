import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
test("eight current NFTY looks lazy-load as distinct, stable, visible frames", async ({
  page,
}) => {
  test.setTimeout(70000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const models = new Set<string>(),
    bad: string[] = [];
  page.on("response", (r) => {
    if (r.url().endsWith(".glb")) {
      models.add(r.url());
      if (r.status() !== 200) bad.push(r.url());
    }
  });
  page.on("pageerror", (e) => bad.push(e.message));
  // Preserve the fully baked legacy fallback path independently.
  await page.route("**/keepsake.json",async route=>{const data=await (await route.fetch()).json();delete data.wardrobe;await route.fulfill({json:data})});
  await page.goto("./");
  const root = page.locator("#globe");
  await expect(root).toHaveAttribute("data-ready", "true");
  await expect(root).toHaveAttribute("data-render", "webgl");
  const states = (await (await page.request.get("keepsake.json")).json())
    .states as { id: string; label: string; model: string }[];
  expect(states.length).toBe(8);
  expect(models.size).toBe(1);
  const hashes = new Set<string>();
  for (const [i, s] of states.entries()) {
    if (i) {
      await page.getByRole("button", { name: "Snowglobe settings" }).click();
      await page.getByRole("button", { name: "Next look" }).click();
      await page.keyboard.press("Escape");
    }
    await expect(root).toHaveAttribute("data-pose", s.id);
    await page.mouse.move(1, 1);
    await expect(page.locator("#pose")).toHaveAttribute("title", s.label);
    const crop = await page.screenshot({
      clip: { x: 70, y: 190, width: 250, height: 455 },
      animations: "disabled",
    });
    hashes.add(createHash("sha256").update(crop).digest("hex"));
    if (process.env.SNOW_CAPTURE) {
      const dir = path.resolve(".qa/wardrobe");
      fs.mkdirSync(dir, { recursive: true });
      await page.screenshot({
        path: path.join(
          dir,
          String(i + 1).padStart(2, "0") + "-" + s.id + ".png",
        ),
      });
    }
  }
  expect(hashes.size).toBe(states.length);
  expect(models.size).toBe(8);
  expect(bad).toEqual([]);
  await page.getByRole("button", { name: "Snowglobe settings" }).click();
  await page.getByRole("button", { name: "Next look" }).click();
  await expect(root).toHaveAttribute("data-pose", states[0].id);
  expect(models.size).toBe(8);
});
