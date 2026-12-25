import { test, expect, chromium, type Page } from "@playwright/test";
import { readFile, cp, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { createHash } from "node:crypto";
import path from "node:path";
import { serve } from "../../tools/preview-core.mjs";

test.use({
  serviceWorkers: "allow",
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});
const ready = async (p: Page) => {
  await expect(p.locator("#globe")).toHaveAttribute("data-render", "webgl");
  await expect(p.locator("#globe")).toHaveAttribute("data-pose", /.+/);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await expect(p.locator("#pwa-status")).not.toContainText("Preparing");
};
const pickHead = async (p: Page, id: string) => {
  await p.locator("#settings-toggle").click();
  await p.locator("#mode-wardrobe").click();
  await p.locator('[data-slot="head"]').click();
  await p.locator('[data-choice="head-' + id + '"]').click();
  await expect(p.locator("#globe")).toHaveAttribute(
    "data-pose",
    new RegExp("^" + id + "[|:/_-]"),
  );
  await p.locator("#settings-close").click();
};

test("installable in the Pages scope; worn and complete wardrobes survive real disconnected launches", async ({}, info) => {
  test.setTimeout(110000);
  const context = await chromium.launchPersistentContext(
    info.outputPath("install-profile"),
    {
      headless: true,
      channel: process.platform === "win32" ? "msedge" : "chromium",
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  );
  const page = context.pages()[0] ?? (await context.newPage());
  const root = path.resolve("dist");
  let server = serve({ root, prefix: "/snow/", port: 0 });
  await once(server, "listening");
  const port = server.address().port,
    base = "http://127.0.0.1:" + port + "/snow/";
  const stop = async () => {
    if (server.listening)
      await new Promise<void>((r) => server.close(() => r()));
  };
  try {
    await page.goto(base);
    await ready(page);
    const cdp = await context.newCDPSession(page);
    const m = await cdp.send("Page.getAppManifest");
    expect(m.url).toBe(base + "manifest.webmanifest");
    expect(m.errors).toEqual([]);
    const manifest = JSON.parse(m.data!);
    expect(manifest.display).toBe("standalone");
    expect(new URL(manifest.scope, m.url).href).toBe(base);
    expect(new URL(manifest.start_url, m.url).href).toBe(base);
    expect(new URL(manifest.id, m.url).href).toBe(base);
    const install = await cdp.send("Page.getInstallabilityErrors");
    expect(install.installabilityErrors.map((x) => x.errorId)).toEqual([]);
    const icons = await page.evaluate(async () => {
      const out = [];
      for (const file of [
        "app-192.png",
        "app-512.png",
        "app-maskable-512.png",
        "apple-touch-icon.png",
      ]) {
        const i = await createImageBitmap(
          await (await fetch("./" + file)).blob(),
        );
        out.push([i.width, i.height]);
        i.close();
      }
      return out;
    });
    expect(icons).toEqual([
      [192, 192],
      [512, 512],
      [512, 512],
      [180, 180],
    ]);
    const scope = await page.evaluate(async () => ({
      scope: (await navigator.serviceWorker.ready).scope,
      sibling: !!(await navigator.serviceWorker.getRegistration("/not-snow/")),
    }));
    expect(scope).toEqual({ scope: base, sibling: false });
    const cacheInfo = () =>
      page.evaluate(async () => {
        const key = (await caches.keys()).find((k) =>
          k.startsWith("snowglobe:"),
        )!;
        return (await (await caches.open(key)).keys()).map((k) => k.url);
      });
    expect(
      (await cacheInfo()).filter((v) => v.endsWith(".glb")).length,
    ).toBeLessThan(10);
    const response = await page.evaluate(async () => [
      ...(await Promise.all(
        [
          "./.git/config",
          "./private/none.png",
          "./models/unlisted.glb",
          "../not-snow/",
        ].map(async (u) => (await fetch(u)).status),
      )),
    ]);
    expect(response).toEqual([404, 404, 404, 404]);
    await pickHead(page, "wavy");
    const pose = await page.locator("#globe").getAttribute("data-pose");
    await stop();
    await page.reload();
    await ready(page);
    await expect(page.locator("#globe")).toHaveAttribute("data-pose", pose!);
    await page.screenshot({ path: info.outputPath("offline-mobile.png") });
    server = serve({ root, prefix: "/snow/", port });
    await once(server, "listening");
    await page.locator("#settings-toggle").click();
    await page.locator("#pwa-options summary").click();
    await page.locator("#pwa-save").click();
    await expect(page.locator("#pwa-status")).toHaveText(
      "All looks saved on this device.",
      { timeout: 40000 },
    );
    await page.locator("#settings-close").click();
    await stop();
    await page.reload();
    await ready(page);
    await pickHead(page, "space-buns");
    // Full download also caches items that have never been dropped on this device.
    await page.locator("#settings-toggle").click();
    await page.locator("#mode-goodies").click();
    const yarn = page.locator('[data-goodie="wool-ball"]');
    await yarn.click();
    await expect(page.locator("#scene")).toHaveAttribute(
      "data-goodies",
      "wool-ball",
    );
    await yarn.click();
    await expect(page.locator("#scene")).toHaveAttribute("data-goodies", "");
    await yarn.click();
    await expect(page.locator("#scene")).toHaveAttribute(
      "data-goodies",
      "wool-ball",
    );
    await page.locator("#settings-close").click();
    await page.screenshot({ path: info.outputPath("offline-switched.png") });
    await page.reload();
    await ready(page);
    await expect(page.locator("#scene")).toHaveAttribute(
      "data-goodies",
      "wool-ball",
    );
    expect(
      (await cacheInfo()).every(
        (v) => v.startsWith(base) && !v.includes("private"),
      ),
    ).toBe(true);
  } finally {
    await context.close();
    await stop();
  }
});

test("an updated release waits without mixing art or affecting sibling caches", async ({
  page,
  context,
}, info) => {
  test.setTimeout(90000);
  const root = info.outputPath("release");
  await cp(path.resolve("dist"), root, { recursive: true });
  const server = serve({ root, prefix: "/snow/", port: 0 });
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/snow/";
  try {
    await page.goto(base);
    await ready(page);
    await page.evaluate(() =>
      caches.open("snowglobe:%2Fsibling%2F:keep").then(() => null),
    );
    const file = path.join(root, "index.html");
    const oldHtml = await readFile(file, "utf8"),
      nextHtml = oldHtml.replace(
        "<title>Snowglobe</title>",
        "<title>Snowglobe update fixture</title>",
      );
    expect(oldHtml).not.toBe(nextHtml);
    await writeFile(file, nextHtml);
    const swfile = path.join(root, "sw.js"),
      oldSW = await readFile(swfile, "utf8");
    const hash = (str: string) =>
      "sha256-" + createHash("sha256").update(str).digest("base64");
    const nextSW = oldSW
      .replace(hash(oldHtml), hash(nextHtml))
      .replace(/"version":"[0-9a-f]{24}"/, '"version":"second-test-release"');
    expect(nextSW).not.toBe(oldSW);
    await writeFile(swfile, nextSW);
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
    });
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const r = await navigator.serviceWorker.ready;
            return r.waiting?.state;
          }),
        { timeout: 20000 },
      )
      .toBe("installed");
    expect(await page.title()).toBe("Snowglobe");
    expect(
      await page.evaluate(() =>
        fetch("./index.html")
          .then((r) => r.text())
          .then((s) => s.includes("Snowglobe update fixture")),
      ),
    ).toBe(false);
    const next = await context.newPage();
    await next.goto(base + "../outside");
    await page.close();
    await expect
      .poll(
        () =>
          next.evaluate(async () => {
            const r = (await navigator.serviceWorker.getRegistrations())[0];
            const keys = (await caches.keys()).filter((k) =>
              k.startsWith("snowglobe:%2Fsnow%2F:"),
            );
            return (
              !r?.installing &&
              !r?.waiting &&
              r?.active?.state === "activated" &&
              keys.length === 1 &&
              keys[0] === "snowglobe:%2Fsnow%2F:second-test-release"
            );
          }),
        { timeout: 20000 },
      )
      .toBe(true);
    await next.goto(base);
    await expect(next).toHaveTitle("Snowglobe update fixture");
    await ready(next);
    const keys = await next.evaluate(() => caches.keys());
    expect(keys.filter((k) => k.startsWith("snowglobe:%2Fsnow%2F:"))).toEqual([
      "snowglobe:%2Fsnow%2F:second-test-release",
    ]);
    expect(keys).toContain("snowglobe:%2Fsibling%2F:keep");
    await next.close();
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
