import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const wardrobe: typeof import("../../public/wardrobe.json") = JSON.parse(
  readFileSync(new URL("../../public/wardrobe.json", import.meta.url), "utf8"),
);

const sections: [string, string, { id: string; tile: number }[]][] = [
  ["head", "head", wardrobe.heads],
  ["head", "glasses", wardrobe.accessories],
  ["top", "top", wardrobe.tops],
  ["bottom", "bottom", wardrobe.bottoms],
  ["shoe", "shoe", wardrobe.shoes],
  ["onePiece", "onePiece", wardrobe.outfits],
  ["details", "hat", wardrobe.headwear],
];
for (const [device, width, height] of [
  ["phone", 390, 844],
  ["desktop", 1080, 700],
] as const) {
  test(
    device +
      ": all native wardrobe previews are proportional, point to the right tile and have a clean gutter",
    async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("./");
      await expect(page.locator("#globe")).toHaveAttribute(
        "data-ready",
        "true",
      );
      await page.locator("#wardrobe-toggle").click();
      const seen: number[] = [];
      for (const [section, prefix, items] of sections) {
        await page.locator('[data-slot="' + section + '"]').click();
        const rows = await page
          .locator('[data-choice^="' + prefix + '-"] .part-tile')
          .evaluateAll((tiles) =>
            tiles.map((t) => {
              const s = getComputedStyle(t),
                b = t.getBoundingClientRect();
              return {
                key: (t.parentElement as HTMLElement).dataset.choice,
                n: Number((t as HTMLElement).dataset.tile),
                w: b.width,
                h: b.height,
                url: s.backgroundImage,
                size: s.backgroundSize,
                x: parseFloat(s.backgroundPositionX),
                y: parseFloat(s.backgroundPositionY),
              };
            }),
          );
        expect(rows.length).toBe(items.length);
        for (const i of items) {
          const row = rows.find((r) => r.key === prefix + "-" + i.id)!;
          expect(row.n).toBe(i.tile);
          expect(row.w).toBeGreaterThan(10);
          expect(row.w / row.h).toBeCloseTo(1.6, 2);
          expect(row.url).toContain("wardrobe-tiles.webp");
          expect(row.size).toBe("800% 900%");
          expect(row.x).toBeCloseTo(((i.tile % 8) * 100) / 7, 2);
          expect(row.y).toBeCloseTo((Math.floor(i.tile / 8) * 100) / 8, 2);
          seen.push(i.tile);
        }
        if (prefix === "top" || prefix === "shoe" || prefix === "hat")
          await page.screenshot({
            path: info.outputPath(device + "-" + prefix + ".png"),
          });
      }
      expect(new Set(seen).size).toBe(66);
      const atlas = await page.evaluate(async (ids) => {
        const im = await createImageBitmap(
            await (await fetch("wardrobe-tiles.webp")).blob(),
          ),
          c = document.createElement("canvas");
        c.width = im.width;
        c.height = im.height;
        const ctx = c.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(im, 0, 0);
        im.close();
        const dirty: number[] = [],
          empty: number[] = [];
        for (const id of ids) {
          const bytes = ctx.getImageData(
            (id % 8) * 160,
            Math.floor(id / 8) * 100,
            160,
            100,
          ).data;
          const different = (i: number) =>
            bytes[i + 3] !== bytes[3] ||
            (bytes[i + 3] > 0 &&
              [0, 1, 2].some((k) => Math.abs(bytes[i + k] - bytes[k]) > 4));
          let pixels = 0,
            edge = false;
          for (let y = 0; y < 100; y++)
            for (let x = 0; x < 160; x++) {
              if (!different(4 * (y * 160 + x))) continue;
              pixels++;
              if (x < 2 || y < 2 || x > 157 || y > 97) edge = true;
            }
          if (edge) dirty.push(id);
          if (pixels < 45) empty.push(id);
        }
        return { width: c.width, height: c.height, dirty, empty };
      }, seen);
      expect(atlas).toEqual({ width: 1280, height: 900, dirty: [], empty: [] });
    },
  );
}

test("original Ashley really loads the court sneakers; barefoot is an explicit saved choice, not the reset default", async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  const fetched: string[] = [];
  page.on("response", (r) => {
    if (r.ok() && r.url().endsWith(".glb")) fetched.push(r.url());
  });
  await page.goto("./");
  const globe = page.locator("#globe");
  await expect(globe).toHaveAttribute(
    "data-pose",
    /^straight[|:/_-]heart[|:/_-]jeans[|:/_-]court-sneaker/,
  );
  expect(fetched.some((s) => s.endsWith("/court-sneaker.glb"))).toBe(true);
  expect(fetched.some((s) => s.includes("/barefoot-"))).toBe(false);
  await page.screenshot({ path: info.outputPath("fresh-sneakers.png") });
  await page.locator("#wardrobe-toggle").click();
  await page.locator('[data-slot="shoe"]').click();
  await expect(
    page.locator('[data-choice="shoe-court-sneaker"]'),
  ).toHaveAttribute("aria-pressed", "true");
  await page.locator('[data-choice="shoe-barefoot"]').click();
  await expect(globe).toHaveAttribute("data-pose", /barefoot/);
  await page.reload();
  await expect(globe).toHaveAttribute("data-pose", /barefoot/);
  await page.locator("#settings-toggle").click();
  await page.locator("#reset").click();
  await expect(globe).toHaveAttribute("data-pose", /court-sneaker/);
  await page.reload();
  await expect(globe).toHaveAttribute("data-pose", /court-sneaker/);
});
