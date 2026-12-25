import {
  groups,
  partSlots,
  selectedParts,
  type Catalog,
  type Outfit,
  type Slot,
} from "./wardrobe";
const names: Record<Slot, string> = {
  head: "Hair",
  top: "Tops",
  bottom: "Bottoms",
  shoe: "Shoes",
};
const byId = (n: string) => document.getElementById(n)!;
function button(label: string, cl: string, click: () => void) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cl;
  b.textContent = label;
  b.addEventListener("click", click);
  return b;
}
export function dressingRoom(
  c: Catalog,
  initial: Outfit,
  choose: (patch: Partial<Outfit>) => void,
  shuffle: () => void,
  onLayout: () => void,
) {
  let state = initial,
    slot: Slot = "head";
  const root = byId("closet"),
    nav = byId("closet-nav"),
    group = byId("closet-items"),
    colors = byId("closet-colors"),
    feedback = byId("closet-feedback");
  const modes = byId("settings-modes"),
    globe = byId("globe-settings"),
    wardrobeBtn = byId("mode-wardrobe") as HTMLButtonElement,
    globeBtn = byId("mode-globe") as HTMLButtonElement;
  modes.hidden = false;
  function section(wardrobe: boolean) {
    root.hidden = !wardrobe;
    globe.hidden = wardrobe;
    wardrobeBtn.setAttribute("aria-pressed", String(wardrobe));
    globeBtn.setAttribute("aria-pressed", String(!wardrobe));
    byId("settings-panel").dataset.mode = wardrobe ? "wardrobe" : "globe";
    byId("settings-panel").scrollTop = 0;
    onLayout();
  }
  wardrobeBtn.addEventListener("click", () => section(true));
  globeBtn.addEventListener("click", () => section(false));
  byId("closet-shuffle").addEventListener("click", shuffle);
  for (const k of partSlots) {
    const b = button(names[k], "slot-tab", () => {
      slot = k;
      draw();
    });
    b.dataset.slot = k;
    nav.append(b);
  }
  function addColors(
    label: string,
    options: { id: string; label: string; swatch?: string }[],
    key: "base" | "streak" | "polish",
  ) {
    const box = document.createElement("div");
    box.className = "dye-row";
    const title = document.createElement("span");
    title.textContent = label;
    box.append(title);
    const opt = document.createElement("div");
    opt.className = "dyes";
    opt.setAttribute("role", "group");
    opt.setAttribute("aria-label", label);
    for (const item of options) {
      const b = button("", "dye", () => choose({ [key]: item.id }));
      b.dataset.choice = key + "-" + item.id;
      b.title = item.label;
      b.setAttribute("aria-label", label + ": " + item.label);
      b.setAttribute("aria-pressed", String(item.id === state[key]));
      b.style.setProperty("--chip", item.swatch ?? "#ddd");
      if (item.id === "none") b.classList.add("no-streak");
      opt.append(b);
    }
    box.append(opt);
    colors.append(box);
  }
  function draw() {
    const focused = (document.activeElement as HTMLElement)?.dataset.choice;
    const list = c[groups[slot]];
    for (const b of nav.querySelectorAll<HTMLButtonElement>("button"))
      b.setAttribute("aria-pressed", String(b.dataset.slot === slot));
    group.replaceChildren();
    group.setAttribute("aria-label", names[slot]);
    colors.replaceChildren();
    for (const item of list) {
      const b = button(item.label, "part-choice", () =>
        choose({ [slot]: item.id }),
      );
      b.dataset.choice = slot + "-" + item.id;
      b.setAttribute("aria-pressed", String(state[slot] === item.id));
      const thumb = document.createElement("i");
      thumb.setAttribute("aria-hidden", "true");
      thumb.className = "part-tile";
      if (c.tiles && item.tile !== undefined) {
        const n = item.tile,
          cols = c.tiles.columns,
          rows = c.tiles.rows;
        thumb.style.backgroundImage =
          'url("' + new URL(c.tiles.file, document.baseURI).href + '")';
        thumb.style.backgroundSize = cols * 100 + "% " + rows * 100 + "%";
        thumb.style.backgroundPosition =
          (cols === 1 ? 0 : (100 * (n % cols)) / (cols - 1)) +
          "% " +
          (rows === 1 ? 0 : (100 * Math.floor(n / cols)) / (rows - 1)) +
          "%";
      } else {
        thumb.classList.add("fallback-chip");
        thumb.style.backgroundColor = item.swatch ?? "#6b8890";
      }
      b.prepend(thumb);
      group.append(b);
    }
    if (slot === "head") {
      addColors("Base", c.hairColors.base.options, "base");
      addColors("Streak", c.hairColors.streak.options, "streak");
      if (c.accessories?.length) {
        const row = document.createElement("div");
        row.className = "dye-row";
        row.setAttribute("role", "group");
        row.setAttribute("aria-label", "Glasses");
        const name = document.createElement("span");
        name.textContent = "Eyewear";
        row.append(name);
        const picks = document.createElement("div");
        picks.className = "eyewear-picks";
        for (const opt of [
          { id: "none", label: "No glasses" },
          ...c.accessories,
        ]) {
          const b = button(opt.label, "eyewear-choice", () =>
            choose({ glasses: opt.id }),
          );
          b.dataset.choice = "glasses-" + opt.id;
          b.setAttribute("aria-pressed", String(state.glasses === opt.id));
          picks.append(b);
        }
        row.append(picks);
        colors.append(row);
      }
    }
    if (slot === "shoe") {
      const shoe = c.shoes.find((x) => x.id === state.shoe);
      if (shoe?.variants) addColors("Nail polish", shoe.variants, "polish");
    }
    const selected = selectedParts(c, state);
    byId("closet-selection").textContent =
      names[slot] +
      " / " +
      (slot === "shoe"
        ? c.shoes.find((s) => s.id === state.shoe)!.label
        : selected[slot].label);
    if (focused) {
      const next = Array.from(
        root.querySelectorAll<HTMLButtonElement>("[data-choice]"),
      ).find((b) => b.dataset.choice === focused);
      next?.focus({ preventScroll: true });
    }
  }
  function update(o: Outfit, loading = false, msg = "") {
    state = o;
    root.setAttribute("aria-busy", String(loading));
    feedback.textContent = msg || (loading ? "Dressing..." : "");
    draw();
  }
  section(false);
  draw();
  return {
    update,
    disable() {
      wardrobeBtn.disabled = true;
      section(false);
    },
    focus() {
      (!root.hidden ? wardrobeBtn : byId("snow")).focus({
        preventScroll: true,
      });
    },
  };
}
