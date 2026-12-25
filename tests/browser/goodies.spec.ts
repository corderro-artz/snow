import { test, expect, type Page } from "@playwright/test";

const ids = ["hot-coffee", "iced-coffee", "wool-ball", "almond-bar"] as const;
const activate = async (p: Page) => {
  await p.goto("./");
  await expect(p.locator("#globe")).toHaveAttribute("data-ready", "true");
  await p.locator("#settings-toggle").click();
  await p.locator("#mode-goodies").click();
};
const card = (p: Page, id: string) => p.locator('[data-goodie="' + id + '"]');
test.use({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
test("the box drops and removes exactly one of each actual model; reopen, reload and reset", async ({
  page,
}, info) => {
  const fetches: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/models/goodies/") && r.url().endsWith(".glb"))
      fetches.push(r.url());
  });
  await activate(page);
  const c = page.locator("#scene");
  const pose = await page.locator("#globe").getAttribute("data-pose");
  await expect(c).toHaveAttribute("data-goodies", "");
  expect(fetches).toHaveLength(0);
  for (const id of ids) {
    await card(page, id).click();
    await expect(card(page, id)).toHaveAttribute("aria-busy", "false");
  }
  const all = [...ids].sort().join(",");
  await expect(c).toHaveAttribute("data-goodies", all);
  await page.screenshot({ path: info.outputPath("mobile-box.png") });
  await page.locator("#settings-close").click();
  await page.screenshot({ path: info.outputPath("mobile-all-four.png") });
  // In the actual WebGL scene, every reduced-motion item is separately pickable.
  const viewport = (await c.boundingBox())!;
  const aspect = viewport.width / viewport.height;
  for (const [i, id] of ids.entries()) {
    const halfWidth = [0.112, 0.112, 0.16, 0.2][i];
    const x =
      (i % 2 ? 1 : -1) *
      Math.min(aspect * 0.69, 0.9, aspect - 0.016 - halfWidth);
    const y = i < 2 ? 0.63 : -0.72;
    await page.mouse.click(
      viewport.x + viewport.width * (0.5 + x / (2 * aspect)),
      viewport.y + viewport.height * (0.5 - y / 2),
    );
    await expect(page.locator("#globe")).toHaveAttribute(
      "data-last-goodie",
      id,
    );
    await expect(page.locator("#globe")).toHaveAttribute("data-pose", pose!);
  }
  await page.locator("#settings-toggle").click();
  await card(page, "hot-coffee").click();
  await expect(c).toHaveAttribute(
    "data-goodies",
    "almond-bar,iced-coffee,wool-ball",
  );
  await card(page, "hot-coffee").click();
  await expect(c).toHaveAttribute("data-goodies", all);
  expect(fetches).toHaveLength(4); // a re-add reuses its loaded native mesh
  await page.reload();
  await expect(c).toHaveAttribute("data-goodies", all);
  await page.setViewportSize({ width: 960, height: 540 });
  await page.screenshot({ path: info.outputPath("landscape-all-four.png") });
  await page.locator("#settings-toggle").click();
  await page.locator("#mode-globe").click();
  await page.locator("#reset").click();
  await expect(c).toHaveAttribute("data-goodies", "");
  await page.reload();
  await expect(c).toHaveAttribute("data-goodies", "");
});
test("rapid add/remove, reset in flight and failed load never introduce ghost objects", async ({
  page,
}) => {
  let release!: () => void, seen!: () => void;
  let gate = new Promise<void>((r) => (release = r)),
    started = new Promise<void>((r) => (seen = r));
  await page.route("**/models/goodies/wool-ball.glb", async (route) => {
    seen();
    await gate;
    await route.continue();
  });
  await activate(page);
  const c = page.locator("#scene");
  await card(page, "wool-ball").click();
  await started;
  await card(page, "wool-ball").click();
  release();
  await expect(card(page, "wool-ball")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(c).toHaveAttribute("data-goodies", "");
  await card(page, "wool-ball").click();
  await expect(c).toHaveAttribute("data-goodies", "wool-ball");
  await page.route(
    "**/models/goodies/iced-coffee.glb",
    (route) => route.abort("failed"),
    { times: 1 },
  );
  await card(page, "iced-coffee").click();
  await expect(page.locator("#goodies-status")).toContainText("Tap to retry");
  await expect(card(page, "iced-coffee")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await card(page, "iced-coffee").click();
  await expect(c).toHaveAttribute("data-goodies", "iced-coffee,wool-ball");
  gate = new Promise<void>((r) => (release = r));
  started = new Promise<void>((r) => (seen = r));
  await page.route("**/models/goodies/almond-bar.glb", async (route) => {
    seen();
    await gate;
    await route.continue();
  });
  await card(page, "almond-bar").click();
  await started;
  await page.locator("#mode-globe").click();
  await page.locator("#reset").click();
  release();
  await page.waitForLoadState("networkidle");
  await expect(c).toHaveAttribute("data-goodies", "");
  await page.reload();
  await expect(c).toHaveAttribute("data-goodies", "");
});

test("reset before a delayed manifest resolves also clears previously selected items", async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.addInitScript(() =>
    localStorage.setItem("snowglobe.goodies.v1", '["wool-ball"]'),
  );
  await page.route("**/goodies.json", async (r) => {
    await gate;
    await r.continue();
  });
  await page.goto("./", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#globe")).toHaveAttribute("data-ready", "true");
  await page.locator("#settings-toggle").click();
  await page.locator("#reset").click();
  release();
  await page.locator("#mode-goodies").click();
  await expect(card(page, "wool-ball")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.locator("#scene")).toHaveAttribute("data-goodies", "");
});
