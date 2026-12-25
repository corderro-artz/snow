import { expect, test, type Page } from "@playwright/test";

const ready = async (page: Page) => {
  await page.goto("./");
  await expect(page.locator("#globe")).toHaveAttribute("data-ready", "true");
};
const tilt = (p: Page, gamma = 40) =>
  p.evaluate(
    (g) =>
      window.dispatchEvent(
        new DeviceOrientationEvent("deviceorientation", { beta: 45, gamma: g }),
      ),
    gamma,
  );
const sensors = async (p: Page, gate: "absent" | "granted" | "denied") => {
  await p.addInitScript((mode) => {
    const calls: { kind: string; active: boolean }[] = [];
    Object.defineProperty(window, "motionRequests", { value: calls });
    for (const [kind, api] of [
      ["orientation", DeviceOrientationEvent],
      ["motion", DeviceMotionEvent],
    ] as const) {
      Object.defineProperty(api, "requestPermission", {
        value:
          mode === "absent"
            ? undefined
            : () => {
                calls.push({ kind, active: navigator.userActivation.isActive });
                return Promise.resolve(mode);
              },
      });
    }
  }, gate);
};
const calls = (p: Page) =>
  p.evaluate(() => Reflect.get(window, "motionRequests"));
const states = (p: Page, s: string) =>
  expect(p.locator("#globe")).toHaveAttribute("data-motion", s);
const sceneTap = (p: Page) => p.touchscreen.tap(195, 422);
test.describe("mobile motion default", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  test("fresh HTTPS-capable phone responds to its first sensor event without input, and Off is sticky", async ({
    page,
  }, info) => {
    await sensors(page, "absent");
    await ready(page);
    await states(page, "auto");
    await tilt(page);
    await states(page, "on");
    await expect(page.locator("#globe")).toHaveAttribute("data-gravity", /\d/);
    await expect(page.locator("#settings-panel")).toBeHidden();
    await page.screenshot({
      path: info.outputPath("auto-tilt-original-globe.png"),
    });
    await page.locator("#settings-toggle").tap();
    await page.locator("#motion").tap();
    await states(page, "off");
    await page.reload();
    await states(page, "off");
    await tilt(page);
    await expect(page.locator("#globe")).not.toHaveAttribute(
      "data-gravity",
      /\d/,
    );
    await page.locator("#settings-toggle").tap();
    await page.locator("#motion").tap();
    await tilt(page, -30);
    await states(page, "on");
    expect(await calls(page)).toEqual([]);
  });
  test("gated phone asks both APIs only on a genuine globe gesture without also shuffling", async ({
    page,
  }, info) => {
    await sensors(page, "granted");
    await ready(page);
    await states(page, "gesture");
    await page.locator("#settings-toggle").tap();
    await page.locator("#settings-close").tap();
    expect(await calls(page)).toEqual([]);
    const before = await page.locator("#globe").getAttribute("data-pose");
    await sceneTap(page);
    expect(await calls(page)).toEqual([
      { kind: "orientation", active: true },
      { kind: "motion", active: true },
    ]);
    await tilt(page);
    await states(page, "on");
    await expect(page.locator("#globe")).toHaveAttribute("data-pose", before!);
    await page.screenshot({
      path: info.outputPath("gated-first-tap-retains-outfit.png"),
    });
    await page.touchscreen.tap(20, 620);
    expect(await calls(page)).toHaveLength(2);
  });
  test("denial retains drag and does not repeat even on a new visit", async ({
    page,
  }) => {
    await sensors(page, "denied");
    await ready(page);
    await sceneTap(page);
    await states(page, "denied");
    await page.touchscreen.tap(25, 320);
    expect(await calls(page)).toHaveLength(2);
    await page.mouse.move(100, 450);
    await page.mouse.down();
    await page.mouse.move(240, 400, { steps: 4 });
    await page.mouse.up();
    await expect(page.locator("#globe")).toHaveAttribute(
      "data-last-input",
      "drag",
    );
    await page.reload();
    await states(page, "off");
    await sceneTap(page);
    expect(await calls(page)).toEqual([]);
  });
  test("reduced motion never arms or asks; normal motion can resume on preference change", async ({
    page,
  }) => {
    await sensors(page, "granted");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await ready(page);
    await sceneTap(page);
    await tilt(page);
    await states(page, "reduced");
    expect(await calls(page)).toEqual([]);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await states(page, "gesture");
    await page.locator("#settings-toggle").tap();
    await page.locator("#motion-opt-out").tap();
    await states(page, "off");
    await page.locator("#settings-close").tap();
    await sceneTap(page);
    expect(await calls(page)).toEqual([]);
  });
  test("gated mobile can request permission directly in settings", async ({
    page,
  }) => {
    await sensors(page, "granted");
    await ready(page);
    await page.locator("#settings-toggle").tap();
    await expect(page.locator("#motion")).toHaveText("Enable tilt");
    await page.locator("#motion").tap();
    expect(await calls(page)).toEqual([
      { kind: "orientation", active: true },
      { kind: "motion", active: true },
    ]);
    await tilt(page);
    await states(page, "on");
    await expect(page.locator("#motion-opt-out")).toBeHidden();
  });
  test("pre-authorized gated sensors start without a redundant request", async ({
    page,
  }) => {
    await sensors(page, "granted");
    await ready(page);
    await tilt(page);
    await page.evaluate(() =>
      window.dispatchEvent(
        new DeviceMotionEvent("devicemotion", {
          acceleration: { x: 0, y: 0, z: 0 },
        }),
      ),
    );
    await states(page, "on");
    await page.touchscreen.tap(20, 620);
    expect(await calls(page)).toEqual([]);
  });
});
test("a mouse desktop never triggers automatic motion permission requests", async ({
  page,
}) => {
  await sensors(page, "granted");
  await ready(page);
  await states(page, "off");
  await page.locator("#scene").click({ position: { x: 20, y: 200 } });
  await tilt(page);
  await states(page, "off");
  expect(await calls(page)).toEqual([]);
});

test("desktop reset actually detaches previously enabled sensor listeners", async ({
  page,
}) => {
  await sensors(page, "granted");
  await ready(page);
  await page.locator("#settings-toggle").click();
  await page.locator("#motion").click();
  await tilt(page);
  await states(page, "on");
  const before = await page.locator("#globe").getAttribute("data-gravity");
  await page.locator("#reset").click();
  await states(page, "off");
  await tilt(page, -60);
  await states(page, "off");
  expect(await page.locator("#globe").getAttribute("data-gravity")).toBe(
    before,
  );
});
