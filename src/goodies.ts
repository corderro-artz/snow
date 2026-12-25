/** Keep the public inventory deliberately bounded: a box contains four keepsakes, one of each. */
import { goodieIds, type GoodieId } from "./goodie-physics";
export type { GoodieId } from "./goodie-physics";
export type Goodie = {
  id: GoodieId;
  label: string;
  model: string;
  thumbnail: string;
  size: [number, number, number];
  radius: number;
  swatch: string;
};
export function parseGoodies(raw: unknown): Goodie[] {
  const list = (raw as { goodies?: unknown[] })?.goodies;
  if (!Array.isArray(list) || list.length !== goodieIds.length) return [];
  const out: Goodie[] = [];
  for (const id of goodieIds) {
    const item = list.find((v) => (v as Goodie)?.id === id) as
      Goodie | undefined;
    if (
      !item ||
      item.model !== "models/goodies/" + id + ".glb" ||
      item.thumbnail !== "models/goodies/" + id + ".png" ||
      typeof item.label !== "string" ||
      !item.label.trim() ||
      item.label.length > 40 ||
      !/^#[0-9a-f]{6}$/i.test(item.swatch) ||
      !Array.isArray(item.size) ||
      item.size.length !== 3 ||
      !item.size.every((n) => Number.isFinite(n) && n > 0 && n <= 1) ||
      !Number.isFinite(item.radius) ||
      item.radius <= 0 ||
      item.radius > 1
    )
      return [];
    out.push(item);
  }
  return out;
}
export async function loadGoodies(file?: string) {
  if (file !== "goodies.json") return [];
  try {
    const r = await fetch(new URL(file, document.baseURI));
    return r.ok ? parseGoodies(await r.json()) : [];
  } catch {
    return [];
  }
}
const storageKey = "snowglobe.goodies.v1";
export function readGoodies() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return goodieIds.filter((id) => Array.isArray(data) && data.includes(id));
  } catch {
    return [];
  }
}
export function writeGoodies(ids: GoodieId[]) {
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify(goodieIds.filter((id) => ids.includes(id))),
    );
  } catch {
    /* storage optional */
  }
}
export type GoodieView = {
  placeGoodie: (g: Goodie, valid: () => boolean) => Promise<boolean>;
  removeGoodie: (id: GoodieId) => void;
};
/** Each switch owns a generation. A late or failed load can never resurrect an object. */
export function goodieBox(items: Goodie[], view: GoodieView) {
  let closed = false;
  const status = document.getElementById("goodies-status")!,
    grid = document.getElementById("goodies-grid")!;
  const desired = new Set<GoodieId>(),
    remaining = new Set(readGoodies());
  const counts = new Map<GoodieId, number>();
  const controls = new Map<GoodieId, HTMLButtonElement>();
  const draw = (id: GoodieId, pending = false) => {
    const b = controls.get(id)!;
    b.setAttribute("aria-pressed", String(desired.has(id)));
    b.setAttribute("aria-busy", String(pending));
    b.querySelector("small")!.textContent = pending
      ? "Dropping…"
      : desired.has(id)
        ? "In globe ✓"
        : "Add +";
  };
  async function select(item: Goodie, enabled: boolean) {
    if (closed) return;
    const id = item.id,
      gen = (counts.get(id) ?? 0) + 1;
    counts.set(id, gen);
    const valid = () => !closed && counts.get(id) === gen && desired.has(id);
    if (!enabled) {
      desired.delete(id);
      remaining.delete(id);
      view.removeGoodie(id);
      writeGoodies([...remaining]);
      draw(id);
      status.textContent = item.label + " removed.";
      return;
    }
    desired.add(id);
    draw(id, true);
    try {
      if (!(await view.placeGoodie(item, valid)) || !valid()) return;
      remaining.add(id);
      writeGoodies([...remaining]);
      draw(id);
      status.textContent = item.label + " added.";
    } catch {
      if (!valid()) return;
      desired.delete(id);
      draw(id);
      status.textContent = item.label + " couldn’t load. Tap to retry.";
    }
  }
  for (const g of items) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "goodie-card";
    b.dataset.goodie = g.id;
    b.setAttribute("aria-label", g.label);
    b.style.setProperty("--goodie-color", g.swatch);
    const img = document.createElement("img");
    img.alt = "";
    img.width = 72;
    img.height = 60;
    img.loading = "lazy";
    img.src = new URL(g.thumbnail, document.baseURI).href;
    const label = document.createElement("strong");
    label.textContent = g.label;
    b.append(img, label, document.createElement("small"));
    controls.set(g.id, b);
    grid.append(b);
    draw(g.id);
    b.addEventListener("click", () => void select(g, !desired.has(g.id)));
  }
  for (const item of items) if (remaining.has(item.id)) void select(item, true);
  return {
    reset() {
      for (const item of items) void select(item, false);
      status.textContent = "The box is ready. Choose a goodie to drop in.";
    },
    disable() {
      closed = true;
      for (const b of controls.values()) b.disabled = true;
    },
  };
}
