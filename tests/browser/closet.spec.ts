import { test, expect, type Page } from "@playwright/test";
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
// Real WebGL + CSS compositor screenshots. Linux SwiftShader/Chrome 161
// reproduced the same render with channel differences of at most two byte
// levels, including the exact CI failure hashes (sometimes only one pixel).
// Decode every pixel, allow that tiny arithmetic roundoff only, and require
// exact alpha + dimensions. Never poll for the desired reference image.
async function difference(p: Page, a: Buffer, b: Buffer) {
  return p.evaluate(
    async ([first, second]) => {
      async function rgba(encoded: string) {
        const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(
          new Blob([bytes], { type: "image/png" }),
        );
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        return ctx.getImageData(0, 0, canvas.width, canvas.height);
      }
      const x = await rgba(first),
        y = await rgba(second);
      if (
        x.width !== 200 ||
        x.height !== 480 ||
        x.width !== y.width ||
        x.height !== y.height
      )
        throw Error("Unexpected screenshot dimensions");
      let maxChannelDelta = 0,
        materiallyChangedPixels = 0,
        exactAlpha = true;
      for (let i = 0; i < x.data.length; i += 4) {
        const delta = Math.max(
          Math.abs(x.data[i] - y.data[i]),
          Math.abs(x.data[i + 1] - y.data[i + 1]),
          Math.abs(x.data[i + 2] - y.data[i + 2]),
        );
        maxChannelDelta = Math.max(maxChannelDelta, delta);
        if (delta > 20) materiallyChangedPixels++;
        if (x.data[i + 3] !== y.data[i + 3]) exactAlpha = false;
      }
      return { maxChannelDelta, materiallyChangedPixels, exactAlpha };
    },
    [a.toString("base64"), b.toString("base64")],
  );
}
async function image(p: Page) {
  await expect(p.locator("#settings-panel")).toBeHidden();
  await expect(p.locator("#globe")).toHaveAttribute("data-ready", "true");
  const shot = async () => {
    await p.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    return p.screenshot({
      clip: { x: 96, y: 180, width: 200, height: 480 },
      animations: "disabled",
    });
  };
  let previous = await shot();
  // Independently settle the compositor: two consecutive observed frames
  // must agree to the measured rendering precision, or fail the test.
  for (let i = 0; i < 5; i++) {
    const next = await shot();
    const d = await difference(p, previous, next);
    if (d.exactAlpha && d.maxChannelDelta <= 2) return next;
    previous = next;
  }
  throw Error("Reduced-motion screenshot did not settle");
}
async function unchanged(p: Page, a: Buffer, b: Buffer) {
  const d = await difference(p, a, b);
  expect(d.exactAlpha).toBe(true);
  expect(d.maxChannelDelta).toBeLessThanOrEqual(2);
}
async function materiallyDifferent(p: Page, a: Buffer, b: Buffer) {
  const d = await difference(p, a, b);
  expect(d.exactAlpha).toBe(true);
  expect(d.materiallyChangedPixels).toBeGreaterThan(500);
  expect(d.maxChannelDelta).toBeGreaterThan(40);
}
const storedLook = (p: Page) =>
  p.evaluate(() => localStorage.getItem("snowglobe.wardrobe.v1"));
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
  await materiallyDifferent(page, start, await image(page));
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
  const models: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(".glb")) models.push(r.url());
  });
  await boot(page);
  const pose = (await k(page))!;
  const stored = await storedLook(page);
  expect(stored).not.toBeNull();
  const initialRequests = [...models];
  expect(initialRequests).toHaveLength(4);
  const plain = await image(page);
  await closet(page);
  await page.locator('[data-choice="base-platinum"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  await expect(page.locator('[data-choice="base-platinum"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Escape");
  const dyed = await image(page);
  await materiallyDifferent(page, plain, dyed);
  await expect(page.locator("#globe")).toHaveAttribute(
    "data-pose",
    pose.replace("|espresso|", "|platinum|"),
  );
  expect(JSON.parse((await storedLook(page))!).base).toBe("platinum");
  expect(models).toEqual(initialRequests);
  await closet(page);
  await page.locator('[data-choice="base-espresso"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  await expect(page.locator('[data-choice="base-espresso"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator("#globe")).toHaveAttribute("data-pose", pose);
  expect(await storedLook(page)).toBe(stored);
  expect(models).toEqual(initialRequests);
  await unchanged(page, plain, await image(page));
});
test("failed module keeps the complete last outfit and can retry", async ({
  page,
}) => {
  await boot(page);
  const start = await k(page);
  const stored = await storedLook(page);
  expect(stored).not.toBeNull();
  const initial = await image(page);
  await page.route("**/top-rust-hoodie.glb", (r) => r.abort(), { times: 1 });
  await closet(page);
  await pick(page, "top", "rust-hoodie");
  await expect(page.locator("#closet-feedback")).toContainText(
    "previous outfit",
  );
  await expect(page.locator("#globe")).toHaveAttribute("data-pose", start!);
  await expect(page.locator('[data-choice="top-heart"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Escape");
  expect(await storedLook(page)).toBe(stored);
  await unchanged(page, initial, await image(page));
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

test("appearance switches change actual pixels, remember the last hue, and do not fetch more clothing", async ({
  page,
}) => {
  const models: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(".glb")) models.push(r.url());
  });
  await boot(page);
  await closet(page);
  await pick(page, "bottom", "blue-denim-shorts");
  await page.locator('[data-slot="head"]').click();
  await page.locator('[data-choice="streak-rose"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  await page.keyboard.press("Escape");
  const marked = await image(page),
    baselineRequests = [...models];
  const sw = async (name: string, on: boolean) => {
    const b = page.getByRole("switch", { name });
    await b.click();
    await expect(b).toHaveAttribute("aria-checked", String(on));
    await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  };
  await closet(page);
  await page.locator('[data-slot="details"]').click();
  await sw("Patchwork tattoos", false);
  await page.keyboard.press("Escape");
  const clean = await image(page),
    ink = await difference(page, marked, clean);
  expect(ink.materiallyChangedPixels).toBeGreaterThan(15);
  expect(ink.maxChannelDelta).toBeGreaterThan(30);
  await closet(page);
  await page.locator('[data-slot="head"]').click();
  await sw("Hair streaks", false);
  await expect(page.locator('[data-choice="streak-rose"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await materiallyDifferent(page, clean, await image(page));
  expect(models).toEqual(baselineRequests);
  await page.reload();
  await expect(page.locator("#globe")).toHaveAttribute("data-ready", "true");
  await closet(page);
  await expect(
    page.getByRole("switch", { name: "Hair streaks" }),
  ).toHaveAttribute("aria-checked", "false");
  await page.locator('[data-slot="details"]').click();
  await expect(
    page.getByRole("switch", { name: "Patchwork tattoos" }),
  ).toHaveAttribute("aria-checked", "false");
  await page.locator('[data-slot="head"]').click();
  await sw("Hair streaks", true);
  await expect(page.locator('[data-choice="streak-rose"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.locator('[data-slot="details"]').click();
  await sw("Patchwork tattoos", true);
  await page.keyboard.press("Escape");
  await unchanged(page, marked, await image(page));
});
test("dresses replace both separates, preserve footwear, and restore the exact previous outfit", async ({
  page,
}) => {
  const assets: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(".glb")) assets.push(r.url());
  });
  await boot(page);
  await closet(page);
  await pick(page, "top", "gray-cold-shoulder");
  await pick(page, "bottom", "light-wash-classic");
  await pick(page, "shoe", "ballet-flats");
  await page.keyboard.press("Escape");
  const previous = await k(page),
    before = await image(page),
    n = assets.length;
  await closet(page);
  await pick(page, "onePiece", "berry-wrap");
  await page.keyboard.press("Escape");
  const dress = await k(page);
  expect(dress).toContain("one:berry-wrap");
  expect(assets.length).toBe(n + 1);
  await materiallyDifferent(page, before, await image(page));
  await page.reload();
  await expect(page.locator("#globe")).toHaveAttribute("data-pose", dress!);
  // Fresh load resolves exactly head, dress and shoes; no torso/bottom leak.
  expect(assets.slice(n + 1)).toHaveLength(3);
  expect(
    assets
      .slice(n + 1)
      .some((u) => u.includes("top-gray") || u.includes("bottom-light-wash")),
  ).toBe(false);
  await closet(page);
  await pick(page, "onePiece", "none");
  await page.keyboard.press("Escape");
  await expect(page.locator("#globe")).toHaveAttribute("data-pose", previous!);
  const after = await image(page);
  if (process.env.SNOW_CAPTURE) {
    fs.mkdirSync(".qa/fit-compare", { recursive: true });
    fs.writeFileSync(".qa/fit-compare/before.png", before);
    fs.writeFileSync(".qa/fit-compare/after.png", after);
  }
  await unchanged(page, before, after);
  await closet(page);
  await pick(page, "onePiece", "indigo-overalls");
  await pick(page, "top", "heart");
  expect(JSON.parse((await storedLook(page))!)).toMatchObject({
    onePiece: "none",
    top: "heart",
    bottom: "light-wash-classic",
    shoe: "ballet-flats",
  });
});

test("natural lips, lipstick, fingernails and barefoot polish are independent, pixel-visible and reversible", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(".glb")) requests.push(r.url());
  });
  await boot(page);
  await closet(page);
  await pick(page, "shoe", "barefoot");
  await page.locator('[data-choice="polish-cherry"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  await page.keyboard.press("Escape");
  const first = await image(page),
    initial = [...requests];
  async function color(key: "lips" | "nails", id: string) {
    await closet(page);
    await page.locator('[data-slot="details"]').click();
    await page.locator('[data-choice="' + key + "-" + id + '"]').click();
    await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
    await page.keyboard.press("Escape");
    return image(page);
  }
  const natural = await color("lips", "natural"),
    a = await difference(page, first, natural);
  expect(a.materiallyChangedPixels).toBeGreaterThan(5);
  const lipstick = await color("lips", "plum");
  expect(
    (await difference(page, natural, lipstick)).materiallyChangedPixels,
  ).toBeGreaterThan(5);
  const polish = await color("nails", "midnight");
  expect(
    (await difference(page, lipstick, polish)).materiallyChangedPixels,
  ).toBeGreaterThan(3);
  expect(JSON.parse((await storedLook(page))!)).toMatchObject({
    lips: "plum",
    nails: "midnight",
    polish: "cherry",
    streakEnabled: true,
    tattoos: true,
  });
  await color("lips", "original");
  await unchanged(page, first, await color("nails", "natural"));
  expect(requests).toEqual(initial);
});

test("a fitted hat and glasses remain independently selectable across hairstyles and through reset", async ({
  page,
}) => {
  await boot(page);
  await closet(page);
  await page.locator('[data-slot="details"]').click();
  await expect(page.locator('[data-choice="hat-none"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.locator('[data-choice="hat-santa"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  await pick(page, "head", "double-braid");
  await page.locator('[data-choice="glasses-glasses"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  await page.keyboard.press("Escape");
  const withHat = await image(page);
  const pose = await k(page);
  expect(pose).toContain("hat:santa");
  await page.reload();
  await expect(page.locator("#globe")).toHaveAttribute("data-pose", pose!);
  await closet(page);
  await page.locator('[data-slot="details"]').click();
  await page.locator('[data-choice="hat-crown"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  await page.keyboard.press("Escape");
  await materiallyDifferent(page, withHat, await image(page));
  await closet(page);
  await page.locator('[data-slot="details"]').click();
  await page.locator('[data-choice="hat-none"]').click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  expect(JSON.parse((await storedLook(page))!)).toMatchObject({
    hat: "none",
    glasses: "glasses",
    head: "double-braid",
  });
  await page.locator("#mode-globe").click();
  await page.locator("#reset").click();
  await expect(page.locator("#closet")).toHaveAttribute("aria-busy", "false");
  expect(JSON.parse((await storedLook(page))!)).toMatchObject({
    hat: "none",
    glasses: "none",
    head: "straight",
    top: "heart",
    nails: "natural",
    streakEnabled: true,
    tattoos: true,
  });
});
