import { test, expect } from "@playwright/test";
import fs from "node:fs";
const source: typeof import("../../public/wardrobe.json") = JSON.parse(
  fs.readFileSync(
    new URL("../../public/wardrobe.json", import.meta.url),
    "utf8",
  ),
);
test("every native piece and color is selectable on a whole dressed figure at normal portrait scale", async ({
  page,
}) => {
  test.setTimeout(360_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const models = new Set<string>();
  page.on("response", (r) => {
    if (r.ok() && r.url().includes("/models/wardrobe/")) models.add(r.url());
  });
  await page.goto("./");
  await expect(page.locator("#globe")).toHaveAttribute("data-ready", "true");
  const select = async (slot: string, id: string) => {
    await page.locator('[data-choice="' + slot + "-" + id + '"]').click();
    await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
    await expect(
      page.locator('[data-choice="' + slot + "-" + id + '"]'),
    ).toHaveAttribute("aria-pressed", "true");
  };
  const section = async (s: string) => {
    await page.locator('[data-slot="' + s + '"]').click();
  };
  const toggle = async () => {
    await page.locator("#settings-toggle").click();
  };
  const opts = {
    head: source.heads,
    top: source.tops,
    bottom: source.bottoms,
    shoe: source.shoes,
  };
  if (process.env.SNOW_CAPTURE)
    fs.mkdirSync(".qa/wardrobe-verified/sweep", { recursive: true });
  await toggle();
  await page.locator("#mode-wardrobe").click();
  for (
    let i = 0;
    i < Math.max(...Object.values(opts).map((x) => x.length));
    i++
  ) {
    const values = Object.entries(opts).map(([s, items]) => [
      s,
      items[i % items.length].id,
    ]);
    for (const [s, id] of values) {
      await section(s);
      await select(s, id);
    }
    await section("head");
    await select("base", source.hairColors.base.options[i % 6].id);
    const hues = source.hairColors.streak.options.filter(
      (t) => !("sameAsBase" in t),
    );
    await select("streak", hues[(i + 1) % hues.length].id);
    await page.keyboard.press("Escape");
    const expected = values.map((x) => x[1]).join("|") + "|";
    expect(
      (await page.locator("#globe").getAttribute("data-pose"))?.startsWith(
        expected,
      ),
    ).toBe(true);
    if (process.env.SNOW_CAPTURE)
      await page.screenshot({
        path:
          ".qa/wardrobe-verified/sweep/look-" +
          String(i + 1).padStart(2, "0") +
          ".png",
      });
    await toggle();
  }
  await section("shoe");
  await select("shoe", "barefoot");
  for (const p of ["natural", "blush", "cherry", "ink"])
    await select("polish", p);
  await section("head");
  await select("glasses", "glasses");
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-pose",
    /\|glasses$/,
  );
  await section("details");
  for (const id of ["lips", "nails"] as const) {
    for (const v of source.cosmetics[id].options) await select(id, v.id);
  }
  await section("onePiece");
  for (const item of source.outfits) {
    await select("onePiece", item.id);
    if (process.env.SNOW_CAPTURE) {
      await page.keyboard.press("Escape");
      await page.screenshot({
        path: ".qa/wardrobe-verified/sweep/" + item.id + ".png",
      });
      await toggle();
    }
  }
  for (const h of source.heads) {
    await section("head");
    await select("head", h.id);
    await section("details");
    for (const hat of source.headwear) {
      await select("hat", hat.id);
      if (process.env.SNOW_CAPTURE) {
        await page.keyboard.press("Escape");
        await page.screenshot({
          path: ".qa/wardrobe-verified/sweep/" + h.id + "-" + hat.id + ".png",
        });
        await toggle();
      }
    }
  }
  await select("hat", "none");
  const files = new Set(
    [
      ...source.heads,
      ...source.tops,
      ...source.bottoms,
      ...source.outfits,
      ...source.shoes,
      ...source.shoes.flatMap((s) =>
        "variants" in s ? (s.variants ?? []) : [],
      ),
      ...source.accessories,
    ].map((o) => o.model),
  );
  for (const h of source.heads)
    for (const hat of source.headwear) {
      const fits = hat.byHead as Record<string, { model: string }> | undefined;
      files.add(fits?.[h.id]?.model ?? hat.model);
    }
  expect([...models].map((s) => s.split("/snow/")[1]).sort()).toEqual(
    [...files].sort(),
  );
  expect(errors).toEqual([]);
});
