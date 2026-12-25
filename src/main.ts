import "./wardrobe.css";
import "./goodies.css";
import { goodieBox, loadGoodies, writeGoodies } from "./goodies";
import "./style.css";
import { loadConfig } from "./config";
import {
  loadWardrobe,
  getOutfit,
  normalize,
  outfitKey,
  randomOutfit,
  saveOutfit,
  type Outfit,
} from "./wardrobe";
import { dressingRoom } from "./dressing-room";
import { GlobeView } from "./scene";
import { vec, type V } from "./physics";
import { startMotion } from "./motion";
import {
  defaults,
  getPreferences,
  parsePreferences,
  savePreferences,
  type Preferences,
  type Wallpaper,
  type Palette,
} from "./preferences";
const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
const canvas = $<HTMLCanvasElement>("#scene"),
  root = $("#globe"),
  hint = $("#hint"),
  status = $("#status"),
  motionBtn = $<HTMLButtonElement>("#motion"),
  motionOptOut = $<HTMLButtonElement>("#motion-opt-out"),
  panel = $("#settings-panel");
const config = await loadConfig();
const catalog = await loadWardrobe(config.wardrobe);
let desired: Outfit | null = catalog ? getOutfit(catalog) : null,
  lastWorn: Outfit | null = null,
  changeId = 0,
  loading = false;
let closet: ReturnType<typeof dressingRoom> | undefined;
let box: ReturnType<typeof goodieBox> | undefined;
const picked = (patch: Partial<Outfit>) => {
  if (!catalog || !desired || !view) return;
  desired = normalize(catalog, { ...desired, ...patch });
  ++changeId;
  closet?.update(desired, true);
  void dress();
};
const shuffle = () => {
  if (catalog && desired) picked(randomOutfit(catalog, desired));
};
async function dress() {
  if (!catalog || !desired || !view || loading) return;
  loading = true;
  try {
    while (view && desired) {
      const id = changeId,
        choice = desired;
      try {
        if (await view.outfit(catalog, choice, () => id === changeId)) {
          lastWorn = choice;
          firstReady = true;
          root.dataset.pose = outfitKey(choice);
          saveOutfit(choice);
          closet?.update(choice);
          status.textContent = "Outfit updated.";
        }
      } catch {
        if (id === changeId) {
          const message =
            "That look couldnâ€™t load. Your previous outfit is unchanged.";
          if (lastWorn) {
            desired = lastWorn;
            closet?.update(lastWorn, false, message);
          } else {
            await show(0);
            closet?.update(
              choice,
              false,
              "Original look shown. Choose an item to retry.",
            );
          }
          setHint(message);
        }
      }
      if (id === changeId) break;
    }
  } finally {
    loading = false;
  }
}
canvas.setAttribute(
  "aria-label",
  config.assetLabel + " floats in the snowglobe.",
);
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
let view: GlobeView | undefined,
  idx = 0,
  seq = 0,
  firstReady = false,
  prefs = getPreferences();
const failed = new Set<number>(),
  labels: Record<Wallpaper, string> = {
    aurora: "Midnight aurora",
    frost: "Icy frost",
    rose: "Rose dusk",
    evergreen: "Evergreen winter",
    bokeh: "Warm bokeh",
  };
const sensorDefault = () => vec(0, -0.72, -0.65);
let lastSensor: V = sensorDefault(),
  drag: {
    id: number;
    x: number;
    y: number;
    lastX: number;
    lastY: number;
    far: boolean;
    desktop: boolean;
  } | null = null;
function setHint(msg: string) {
  hint.textContent = msg;
  status.textContent = msg;
}
const menuSections = {
  globe: {
    id: "globe-settings",
    trigger: "settings-toggle",
    title: "Settings",
  },
  wardrobe: { id: "closet", trigger: "wardrobe-toggle", title: "Wardrobe" },
  goodies: {
    id: "goodies",
    trigger: "goodies-toggle",
    title: "Box of goodies",
  },
} as const;
type Menu = keyof typeof menuSections;
const menus = Object.keys(menuSections) as Menu[];
const menuTrigger = (key: Menu) =>
  $<HTMLButtonElement>("#" + menuSections[key].trigger);
let activeMenu: Menu | null = null;
function syncFitting() {
  view?.setFittingPanel(
    activeMenu && !panel.hidden ? panel.getBoundingClientRect() : null,
    activeMenu === "wardrobe",
  );
}
const fittingObserver = new ResizeObserver(syncFitting);
fittingObserver.observe(panel);
window.addEventListener("resize", syncFitting);
function menu(mode: Menu | null, focus = false) {
  const previous = activeMenu;
  if (mode && menuTrigger(mode).disabled) return;
  if (mode === previous) return;
  activeMenu = mode;
  for (const key of menus) {
    $("#" + menuSections[key].id).hidden = key !== mode;
    menuTrigger(key).setAttribute("aria-expanded", String(key === mode));
  }
  panel.hidden = mode === null;
  if (mode) {
    panel.dataset.mode = mode;
    $("#panel-title").textContent = menuSections[mode].title;
    $("#settings-close").setAttribute(
      "aria-label",
      "Close " + menuSections[mode].title.toLowerCase(),
    );
    panel.scrollTop = 0;
  }
  syncFitting();
  if (mode && focus) $("#settings-close").focus({ preventScroll: true });
  if (!mode && previous && focus)
    menuTrigger(previous).focus({ preventScroll: true });
}
for (const key of menus)
  menuTrigger(key).addEventListener("click", () =>
    menu(activeMenu === key ? null : key, true),
  );
for (const key of menus) $("#" + menuSections[key].id).hidden = true;
$("#settings-close").addEventListener("click", () => menu(null, true));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && activeMenu) {
    e.preventDefault();
    menu(null, true);
  }
});
document.addEventListener(
  "pointerdown",
  (e) => {
    if (activeMenu && !$(".settings").contains(e.target as Node)) {
      const restore = panel.contains(document.activeElement);
      menu(null, restore);
      // Consume the dismissing gesture rather than tapping a different item
      // as its preview is restored to the full scene.
      e.preventDefault();
      e.stopPropagation();
    }
  },
  true,
);
function apply(p: Preferences, persist = true) {
  prefs = parsePreferences(p);
  if (persist) savePreferences(prefs);
  root.dataset.wallpaper = prefs.wallpaper;
  root.dataset.palette = prefs.palette;
  $<HTMLInputElement>("#snow").value = String(prefs.snow);
  $("#snow-value").textContent = String(prefs.snow);
  $<HTMLInputElement>("#ground").value = String(prefs.ground);
  $("#ground-value").textContent = prefs.ground + "%";
  const custom = $<HTMLInputElement>("#custom-color");
  custom.value = prefs.custom;
  $("#custom-wrap").style.setProperty("--custom", prefs.custom);
  $("#custom-wrap").classList.toggle("selected", prefs.palette === "custom");
  custom.setAttribute(
    "aria-label",
    prefs.palette === "custom"
      ? "Custom snow color, selected"
      : "Custom snow color",
  );
  for (const b of panel.querySelectorAll<HTMLButtonElement>(
    "button[data-palette]",
  ))
    b.setAttribute("aria-pressed", String(b.dataset.palette === prefs.palette));
  for (const b of panel.querySelectorAll<HTMLButtonElement>(
    "button[data-wallpaper]",
  ))
    b.setAttribute(
      "aria-pressed",
      String(b.dataset.wallpaper === prefs.wallpaper),
    );
  $("#wallpaper-label").textContent = labels[prefs.wallpaper];
  const roll = $<HTMLButtonElement>("#free-roll");
  roll.setAttribute("aria-pressed", String(prefs.freeRoll));
  roll.textContent = "Free roll: " + (prefs.freeRoll ? "On" : "Off");
  root.dataset.floatMode = prefs.floatMode;
  $("#float-explainer").textContent =
    prefs.floatMode === "free"
      ? "Roam freely, then gently drift home when untouched."
      : "Stay around the center with a gentle spring motion.";
  for (const b of panel.querySelectorAll<HTMLButtonElement>(
    "[data-float-mode]",
  ))
    b.setAttribute(
      "aria-pressed",
      String(b.dataset.floatMode === prefs.floatMode),
    );
  for (const key of ["tilt", "shake", "drag", "roll"] as const) {
    const slider = $<HTMLInputElement>("#response-" + key);
    slider.value = String(prefs.response[key]);
    slider.setAttribute("aria-valuetext", prefs.response[key] + "%");
    $("#response-" + key + "-value").textContent = prefs.response[key] + "%";
  }
  view?.applyPreferences(prefs);
}
for (const b of panel.querySelectorAll<HTMLButtonElement>("[data-float-mode]"))
  b.addEventListener("click", () =>
    apply({
      ...prefs,
      floatMode: b.dataset.floatMode === "center" ? "center" : "free",
    }),
  );
for (const key of ["tilt", "shake", "drag", "roll"] as const) {
  $("#response-" + key).addEventListener("input", (e) =>
    apply({
      ...prefs,
      response: {
        ...prefs.response,
        [key]: Number((e.target as HTMLInputElement).value),
      },
    }),
  );
}
$("#snow").addEventListener("input", (e) =>
  apply({ ...prefs, snow: Number((e.target as HTMLInputElement).value) }),
);
$("#ground").addEventListener("input", (e) =>
  apply({ ...prefs, ground: Number((e.target as HTMLInputElement).value) }),
);
for (const b of panel.querySelectorAll<HTMLButtonElement>(
  "button[data-palette]",
))
  b.addEventListener("click", () =>
    apply({ ...prefs, palette: b.dataset.palette as Palette }),
  );
for (const b of panel.querySelectorAll<HTMLButtonElement>(
  "button[data-wallpaper]",
))
  b.addEventListener("click", () =>
    apply({ ...prefs, wallpaper: b.dataset.wallpaper as Wallpaper }),
  );
const custom = $<HTMLInputElement>("#custom-color");
custom.addEventListener("input", () =>
  apply({ ...prefs, palette: "custom", custom: custom.value }),
);
custom.addEventListener("change", () =>
  apply({ ...prefs, palette: "custom", custom: custom.value }),
);
custom.addEventListener("click", () => {
  if (prefs.palette !== "custom") apply({ ...prefs, palette: "custom" });
});
$("#free-roll").addEventListener("click", () =>
  apply({ ...prefs, freeRoll: !prefs.freeRoll }),
);
$("#reset").addEventListener("click", () => {
  apply({ ...defaults });
  reduce();
  if (box) box.reset();
  else writeGoodies([]);
  if (catalog && desired) picked(normalize(catalog, null));
  setHint("Original look and settings restored.");
});
let releaseSensors = () => {};
function still() {
  motionOptOut.hidden = true;
  releaseSensors();
  view?.dispose();
  view = undefined;
  closet?.disable();
  if (activeMenu !== "globe") menu(activeMenu ? "globe" : null);
  menuTrigger("wardrobe").disabled = true;
  box?.disable();
  menuTrigger("goodies").disabled = true;
  root.dataset.render = "still";
  if (!$("#globe .still-art")) {
    const img = document.createElement("img");
    img.className = "still-art";
    img.src = new URL("keepsake.svg", document.baseURI).href;
    img.alt = "Snowflake ornament";
    canvas.after(img);
  }
  for (const id of [
    "#motion",
    "#stir",
    "#pose",
    "#snow",
    "#ground",
    "#free-roll",
  ])
    $<HTMLButtonElement | HTMLInputElement>(id).disabled = true;
  setHint(
    "3D graphics are unavailable. Wallpaper and color choices remain available.",
  );
}
try {
  view = new GlobeView(canvas, motionPreference.matches);
  root.dataset.render = "webgl";
} catch {
  still();
}
apply(prefs, false);
const motion = startMotion(
  (g) => {
    lastSensor = g;
    if (view && !view.sim.quiet && !drag) {
      view.sim.setTilt(g, true);
      root.dataset.gravity = [g.x, g.y, g.z].map((v) => v.toFixed(2)).join(",");
    }
  },
  () => {
    if (view && !view.sim.quiet) {
      view.sim.stir(1.3);
      root.dataset.lastStir = "motion";
    }
  },
  (state) => {
    root.dataset.motion = state;
    motionOptOut.hidden = state !== "gesture";
    motionBtn.disabled = state === "waiting" || !view;
    motionBtn.setAttribute(
      "aria-pressed",
      String(["on", "shake", "auto"].includes(state)),
    );
    if (state === "denied") {
      prefs = { ...prefs, deviceMotion: false };
      savePreferences(prefs);
    }
    motionBtn.textContent =
      state === "on"
        ? "Tilt on"
        : state === "auto"
          ? "Auto tilt on"
          : state === "shake"
            ? "Shake on"
            : state === "waiting"
              ? "Checkingâ€¦"
              : "Enable tilt";
    const msg = (
      {
        on: "Tilt to drift. Shake gently to stir.",
        auto: "Tilt responds automatically when your device sends motion. You can also drag.",
        gesture: "Tap the globe to allow motion. You can always drag instead.",
        shake: "Shake to stir; drag to tilt.",
        waiting: "Waiting for a motion readingâ€¦",
        denied: "Motion was not enabled. Drag to tilt instead.",
        insecure: "Motion needs HTTPS. Drag to tilt instead.",
        unavailable: "No tilt sensor found. Drag to tilt instead.",
        off: "Drag to tilt. Tap the figure to change its look.",
      } as Record<string, string>
    )[state];
    if (msg) setHint(msg);
  },
  () => prefs.response.shake / 100,
);
releaseSensors = motion.stop;
function reduce() {
  if (!view) return;
  motionOptOut.hidden = true;
  motion.stop();
  lastSensor = sensorDefault();
  view.sim.setTilt(lastSensor, false);
  view.setQuiet(motionPreference.matches);
  $<HTMLButtonElement>("#free-roll").disabled = motionPreference.matches;
  if (view.sim.quiet) {
    motionBtn.disabled = true;
    motionBtn.textContent = "Still mode";
    motionBtn.setAttribute("aria-pressed", "false");
    root.dataset.motion = "reduced";
    $<HTMLButtonElement>("#stir").disabled = true;
    setHint("Reduced motion. Explore looks and wallpapers.");
  } else {
    motionBtn.disabled = false;
    motionBtn.setAttribute("aria-pressed", "false");
    motionBtn.textContent = "Enable tilt";
    $<HTMLButtonElement>("#stir").disabled = false;
    root.dataset.motion = "off";
    setHint("Drag to tilt. Tap the figure to change its look.");
    // A Windows desktop can advertise ten touch points while its primary
    // pointer is a mouse. An iPad with a trackpad can report a Mac desktop.
    const touchFirst =
      matchMedia("(pointer: coarse)").matches ||
      (navigator.maxTouchPoints > 0 &&
        (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
          navigator.platform === "MacIntel"));
    if (touchFirst && prefs.deviceMotion) motion.arm();
  }
}
motionPreference.addEventListener("change", reduce);
reduce();
canvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  motion.stop();
  still();
});
async function show(index: number) {
  const n = ++seq,
    i = (index + config.states.length) % config.states.length,
    s = config.states[i];
  if (!view) return;
  try {
    const applied = await view.state(s);
    if (!applied || n !== seq) return;
    idx = i;
    firstReady = true;
    root.dataset.pose = s.id;
    status.textContent = s.label;
    $("#pose").title = s.label;
  } catch {
    if (n !== seq) return;
    failed.add(i);
    if (!firstReady) still();
    else setHint("That look could not load. The previous pose is still here.");
  }
}
function nextPose() {
  for (let n = 1; n <= config.states.length; n++) {
    const i = (idx + n) % config.states.length;
    if (!failed.has(i) && i !== idx) {
      void show(i);
      return;
    }
  }
  setHint("No other looks are available.");
}
if (catalog && desired && view) {
  closet = dressingRoom(catalog, desired, picked, shuffle);
  menuTrigger("wardrobe").disabled = false;
  $("#pose").textContent = "Shuffle outfit";
  await dress();
} else {
  menuTrigger("wardrobe").disabled = true;
  await show(0);
}
root.dataset.ready = "true";
async function initGoodies() {
  const items = await loadGoodies(config.goodies);
  if (!view || !items.length) return;
  box = goodieBox(items, view);
  menuTrigger("goodies").disabled = false;
}
void initGoodies();
function switchMotionOff() {
  if (!view || view.sim.quiet) return;
  prefs = { ...prefs, deviceMotion: false };
  savePreferences(prefs);
  motion.stop();
  lastSensor = sensorDefault();
  view.sim.setTilt(lastSensor, false);
  motionBtn.setAttribute("aria-pressed", "false");
  motionBtn.textContent = "Enable tilt";
  motionOptOut.hidden = true;
  root.dataset.motion = "off";
  setHint("Drag to tilt. Tap the figure to change its look.");
}
motionOptOut.addEventListener("click", switchMotionOff);
motionBtn.addEventListener("click", () => {
  if (!view || view.sim.quiet) return;
  if (motion.enabled && root.dataset.motion !== "gesture") switchMotionOff();
  else {
    prefs = { ...prefs, deviceMotion: true };
    savePreferences(prefs);
    void motion.enable();
  }
});
$("#pose").addEventListener("click", () => (closet ? shuffle() : nextPose()));
$("#stir").addEventListener("click", () => {
  if (prefs.response.shake === 0) {
    setHint(
      "Shake / stir sensitivity is 0%. Increase it under Motion sensitivity.",
    );
    return;
  }
  view?.sim.stir();
  root.dataset.lastStir = "button";
  status.textContent = "A swirl of snow";
});
canvas.addEventListener("pointerdown", (e) => {
  if (!view || !e.isPrimary || e.button !== 0) return;
  drag = {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    lastX: e.clientX,
    lastY: e.clientY,
    far: false,
    desktop: e.pointerType === "mouse",
  };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  if (!view || !drag || drag.id !== e.pointerId) return;
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 6) drag.far = true;
  if (drag.far && !view.sim.quiet) {
    const span = Math.max(
      45,
      Math.min(canvas.clientHeight, canvas.clientWidth) * 0.27,
    );
    const stepX = (e.clientX - drag.lastX) / span,
      stepY = (drag.lastY - e.clientY) / span;
    view.sim.drag(dx / span, -dy / span, stepX, stepY, drag.desktop);
    root.dataset.lastInput = "drag";
    root.dataset.dragMode = drag.desktop ? "desktop" : "touch";
  }
  drag.lastX = e.clientX;
  drag.lastY = e.clientY;
});
function restoreTilt() {
  if (view)
    view.sim.setTilt(
      motion.trackingTilt ? lastSensor : sensorDefault(),
      motion.trackingTilt,
    );
}
canvas.addEventListener("pointerup", (e) => {
  if (!drag || drag.id !== e.pointerId || !view) return;
  const was = drag;
  drag = null;
  // Touch pointerup, unlike touch pointerdown, carries user activation.
  // Consume this one tap rather than shuffling Ashley behind a permission sheet.
  if (
    e.isTrusted &&
    e.pointerType !== "mouse" &&
    !view.sim.quiet &&
    motion.needsGesture
  ) {
    if (was.far) restoreTilt();
    void motion.enable();
    return;
  }
  if (was.far) {
    restoreTilt();
    return;
  }
  const target = view.hitTarget(e.clientX, e.clientY);
  if (target && target !== "figure") {
    root.dataset.lastGoodie = target;
    if (!view.sim.quiet)
      view.sim.goodies.nudge(target, 0, 0, prefs.response.drag / 100);
    return;
  }
  if (target === "figure") {
    if (closet) shuffle();
    else nextPose();
  }
});
canvas.addEventListener("pointercancel", () => {
  if (drag) restoreTilt();
  drag = null;
});
canvas.addEventListener("lostpointercapture", () => {
  if (drag) restoreTilt();
  drag = null;
});
window.addEventListener("pagehide", (e) => {
  if (!e.persisted) {
    fittingObserver.disconnect();
    window.removeEventListener("resize", syncFitting);
    motion.stop();
    box?.disable();
    view?.dispose();
  }
});
