// Public wardrobe data only. Wear one full-body piece or two separates, never both.
export type Part = {
  id: string;
  label: string;
  model: string;
  translation: [number, number, number];
  swatch?: string;
  tile?: number;
};
export type Hat = Part & {
  rotationX?: number;
  byHead?: Record<string, Pick<Part, "model" | "translation">>;
};
export type Shoe = Part & { variants?: Part[] };
export type Tone = {
  id: string;
  label: string;
  colors: string[];
  swatch: string;
  sameAsBase?: boolean;
};
export type Ramp = { source: string[]; options: Tone[] };
export type Catalog = {
  version: 1;
  heads: Part[];
  tops: Part[];
  bottoms: Part[];
  shoes: Shoe[];
  accessories?: Part[];
  outfits?: Part[];
  headwear?: Hat[];
  cosmetics?: { lips: Ramp; nails: Ramp };
  tattooCleanup?: [string, string][];
  hairColors: { base: Ramp; streak: Ramp };
  tiles?: { file: string; columns: number; rows: number };
};
export type Outfit = {
  head: string;
  glasses: string;
  hat: string;
  top: string;
  bottom: string;
  shoe: string;
  base: string;
  streak: string;
  polish: string;
  onePiece: string;
  streakEnabled: boolean;
  tattoos: boolean;
  lips: string;
  nails: string;
};
export const OUTFIT_KEY = "snowglobe.wardrobe.v1";
export const partSlots = ["head", "top", "bottom", "shoe"] as const;
export const groups = {
  head: "heads",
  top: "tops",
  bottom: "bottoms",
  shoe: "shoes",
} as const;
export type Slot = (typeof partSlots)[number];
const hex = (x: unknown): x is string =>
  typeof x === "string" && /^#[a-f\d]{6}$/i.test(x);
const slug = (x: unknown): x is string =>
  typeof x === "string" && /^[a-z0-9][a-z0-9-]{0,59}$/.test(x);
const validLabel = (x: unknown): x is string =>
  typeof x === "string" && x.trim().length > 0 && x.length <= 80;
function obj(x: unknown): Record<string, unknown> {
  if (!x || typeof x !== "object" || Array.isArray(x))
    throw Error("Invalid wardrobe");
  return x as Record<string, unknown>;
}
function rows<T extends { id: string }>(
  value: unknown,
  read: (x: unknown) => T,
): T[] {
  if (!Array.isArray(value) || !value.length || value.length > 80)
    throw Error("Invalid options");
  const result = value.map(read);
  if (new Set(result.map((x) => x.id)).size !== result.length)
    throw Error("Duplicate option");
  return result;
}
function part(value: unknown): Part {
  const x = obj(value);
  if (
    !slug(x.id) ||
    !validLabel(x.label) ||
    typeof x.model !== "string" ||
    !/^models\/wardrobe\/[a-z0-9][a-z0-9-]*\.glb$/.test(x.model) ||
    !Array.isArray(x.translation) ||
    x.translation.length !== 3 ||
    !x.translation.every(
      (n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 4,
    )
  )
    throw Error("Invalid part");
  return {
    id: x.id,
    label: x.label,
    model: x.model,
    translation: x.translation as Part["translation"],
    ...(hex(x.swatch) ? { swatch: x.swatch } : {}),
    ...(typeof x.tile === "number" && Number.isInteger(x.tile) && x.tile >= 0
      ? { tile: x.tile }
      : {}),
  };
}
function ramp(value: unknown, accent = false): Ramp {
  const x = obj(value);
  if (
    !Array.isArray(x.source) ||
    !x.source.length ||
    x.source.length > 16 ||
    !x.source.every(hex)
  )
    throw Error("Invalid shades");
  const source = x.source as string[];
  return {
    source,
    options: rows(x.options, (t) => {
      const c = obj(t);
      if (
        !slug(c.id) ||
        !validLabel(c.label) ||
        !hex(c.swatch) ||
        !Array.isArray(c.colors) ||
        (!c.sameAsBase && c.colors.length !== source.length) ||
        !c.colors.every(hex) ||
        (c.sameAsBase && !accent)
      )
        throw Error("Invalid color");
      return {
        id: c.id,
        label: c.label,
        swatch: c.swatch,
        colors: c.colors as string[],
        ...(c.sameAsBase ? { sameAsBase: true } : {}),
      };
    }),
  };
}
export function parseCatalog(value: unknown): Catalog {
  const c = obj(value);
  if (c.version !== 1) throw Error("Unsupported wardrobe");
  const p = obj(c.hairColors);
  const result: Catalog = {
    version: 1,
    heads: rows(c.heads, part),
    tops: rows(c.tops, part),
    bottoms: rows(c.bottoms, part),
    shoes: rows(c.shoes, (s) => ({
      ...part(s),
      ...(obj(s).variants ? { variants: rows(obj(s).variants, part) } : {}),
    })),
    hairColors: { base: ramp(p.base), streak: ramp(p.streak, true) },
  };
  if (result.hairColors.streak.options.every((t) => t.sameAsBase))
    throw Error("Missing streak colors");
  if (c.cosmetics) {
    const v = obj(c.cosmetics);
    result.cosmetics = { lips: ramp(v.lips), nails: ramp(v.nails) };
  }
  if (c.headwear)
    result.headwear = rows(c.headwear, (row) => {
      const hat: Hat = part(row),
        raw = obj(row).byHead,
        turn = obj(row).rotationX;
      if (turn !== undefined) {
        if (turn !== 0 && turn !== -Math.PI / 2)
          throw Error("Unsupported hat orientation");
        hat.rotationX = turn;
      }
      if (raw !== undefined) {
        hat.byHead = {};
        for (const [id, fit] of Object.entries(obj(raw))) {
          if (!result.heads.some((h) => h.id === id))
            throw Error("Unknown headwear fitting");
          const { model, translation } = part({
            ...obj(fit),
            id: hat.id,
            label: hat.label,
          });
          hat.byHead[id] = { model, translation };
        }
      }
      return hat;
    });
  if (c.outfits) result.outfits = rows(c.outfits, part);
  if (c.tattooCleanup !== undefined) {
    if (
      !Array.isArray(c.tattooCleanup) ||
      c.tattooCleanup.length > 32 ||
      !c.tattooCleanup.every(
        (p) => Array.isArray(p) && p.length === 2 && p.every(hex),
      ) ||
      new Set(c.tattooCleanup.map((p) => p[0].toLowerCase())).size !==
        c.tattooCleanup.length
    )
      throw Error("Invalid skin pigments");
    result.tattooCleanup = c.tattooCleanup;
  }
  if (c.accessories) result.accessories = rows(c.accessories, part);
  if (c.tiles) {
    const t = obj(c.tiles);
    if (
      t.file === "wardrobe-tiles.webp" &&
      Number.isInteger(t.columns) &&
      Number.isInteger(t.rows) &&
      Number(t.columns) > 0 &&
      Number(t.rows) > 0
    )
      result.tiles = {
        file: t.file,
        columns: Number(t.columns),
        rows: Number(t.rows),
      };
  }
  return result;
}
export async function loadWardrobe(file?: string): Promise<Catalog | null> {
  if (file !== "wardrobe.json") return null;
  try {
    const r = await fetch(new URL(file, document.baseURI));
    if (!r.ok) throw Error();
    return parseCatalog(await r.json());
  } catch {
    return null;
  }
}
function pick<T extends { id: string }>(arr: T[], id: unknown): T {
  return arr.find((x) => x.id === id) ?? arr[0];
}
export function normalize(c: Catalog, v: unknown): Outfit {
  const o: Partial<Outfit> = v && typeof v === "object" ? v : {};
  // A first visit/reset or unknown legacy ID should pick the court sneakers, regardless of catalog order.
  // Never silently replace a deliberate barefoot choice (including saved nail polish).
  const s =
    c.shoes.find((shoe) => shoe.id === o.shoe) ??
    c.shoes.find((shoe) => shoe.id === "court-sneaker") ??
    c.shoes.find((shoe) => !shoe.variants?.length) ??
    c.shoes[0];
  const options = c.shoes.find((s) => s.variants?.length)?.variants;
  return {
    head: pick(c.heads, o.head).id,
    hat: c.headwear?.find((h) => h.id === o.hat)?.id ?? "none",
    glasses: c.accessories?.some((a) => a.id === o.glasses)
      ? o.glasses!
      : "none",
    top: pick(c.tops, o.top ?? "heart").id,
    bottom: pick(c.bottoms, o.bottom).id,
    shoe: s.id,
    base: pick(c.hairColors.base.options, o.base).id,
    // Older saves used a "Match base" color as an off switch.
    streak: pick(
      c.hairColors.streak.options.filter((v) => !v.sameAsBase),
      o.streak,
    ).id,
    streakEnabled:
      typeof o.streakEnabled === "boolean"
        ? o.streakEnabled
        : !c.hairColors.streak.options.find((v) => v.id === o.streak)
            ?.sameAsBase,
    lips: c.cosmetics
      ? pick(c.cosmetics.lips.options, o.lips ?? "original").id
      : "original",
    nails: c.cosmetics
      ? pick(c.cosmetics.nails.options, o.nails ?? "natural").id
      : "natural",
    tattoos: typeof o.tattoos === "boolean" ? o.tattoos : true,
    onePiece: c.outfits?.find((v) => v.id === o.onePiece)?.id ?? "none",
    polish: options ? pick(options, o.polish).id : "",
  };
}
export function selectedParts(c: Catalog, o: Outfit): Record<Slot, Part> {
  const s = pick(c.shoes, o.shoe);
  return {
    head: pick(c.heads, o.head),
    top: pick(c.tops, o.top),
    bottom: pick(c.bottoms, o.bottom),
    shoe: s.variants?.length ? pick(s.variants, o.polish) : s,
  };
}
export function wornModules(
  c: Catalog,
  o: Outfit,
): { key: string; part: Part; rotationX?: number }[] {
  const parts = selectedParts(c, o);
  const one = c.outfits?.find((p) => p.id === o.onePiece);
  const look: { key: string; part: Part; rotationX?: number }[] = one
    ? [
        { key: "head", part: parts.head },
        { key: "onePiece", part: one },
        { key: "shoe", part: parts.shoe },
      ]
    : partSlots.map((key) => ({ key: String(key), part: parts[key] }));
  const glasses = c.accessories?.find((a) => a.id === o.glasses);
  const hat = c.headwear?.find((h) => h.id === o.hat);
  if (hat)
    look.push({
      key: "hat",
      part: { ...hat, ...hat.byHead?.[o.head] },
      rotationX: hat.rotationX,
    });
  if (glasses) look.push({ key: "glasses", part: glasses });
  return look;
}
export function outfitKey(o: Outfit) {
  return [
    o.head,
    o.top,
    o.bottom,
    o.shoe,
    o.base,
    o.streak,
    o.polish,
    ...(o.onePiece !== "none" ? ["one:" + o.onePiece] : []),
    ...(!o.streakEnabled ? ["solid-hair"] : []),
    ...(o.lips !== "original" ? ["lips:" + o.lips] : []),
    ...(o.nails !== "natural" ? ["nails:" + o.nails] : []),
    ...(!o.tattoos ? ["no-ink"] : []),
    ...(o.hat !== "none" ? ["hat:" + o.hat] : []),
    ...(o.glasses && o.glasses !== "none" ? [o.glasses] : []),
  ].join("|");
}
export function randomOutfit(
  c: Catalog,
  previous: Outfit,
  rng = Math.random,
): Outfit {
  const sample = <T extends { id: string }>(a: T[]) =>
    a[Math.min(a.length - 1, Math.floor(rng() * a.length))].id;
  const shoe = pick(c.shoes, sample(c.shoes));
  const streakEnabled = rng() < 0.5;
  const o: Outfit = {
    head: sample(c.heads),
    hat: c.headwear?.length && rng() < 0.26 ? sample(c.headwear) : "none",
    glasses:
      c.accessories?.length && rng() < 0.5 ? sample(c.accessories) : "none",
    top: sample(c.tops),
    bottom: sample(c.bottoms),
    shoe: shoe.id,
    base: sample(c.hairColors.base.options),
    streak: streakEnabled
      ? sample(c.hairColors.streak.options.filter((t) => !t.sameAsBase))
      : previous.streak,
    streakEnabled,
    tattoos: previous.tattoos,
    lips: previous.lips,
    nails: previous.nails,
    onePiece: c.outfits?.length && rng() < 0.4 ? sample(c.outfits) : "none",
    polish: shoe.variants ? sample(shoe.variants) : previous.polish,
  };
  if (outfitKey(o) === outfitKey(previous)) {
    for (const k of partSlots) {
      const a = c[groups[k]];
      if (a.length > 1) {
        o[k] = a[(a.findIndex((x) => x.id === o[k]) + 1) % a.length].id;
        break;
      }
    }
  }
  return o;
}
export function getOutfit(c: Catalog) {
  try {
    return normalize(c, JSON.parse(localStorage.getItem(OUTFIT_KEY) ?? "null"));
  } catch {
    return normalize(c, null);
  }
}
export function saveOutfit(o: Outfit) {
  try {
    localStorage.setItem(OUTFIT_KEY, JSON.stringify(o));
  } catch {
    /* private sessions */
  }
}
export function colorPairs(c: Catalog, o: Outfit): [string, string][] {
  const b = c.hairColors.base,
    s = c.hairColors.streak;
  const bc = pick(b.options, o.base),
    sc = pick(s.options, o.streak);
  const accent =
    !o.streakEnabled || sc.sameAsBase
      ? s.source.map((_, i) => bc.colors[Math.min(i + 1, bc.colors.length - 1)])
      : sc.colors;
  return [
    ...b.source.map((v, i) => [v, bc.colors[i]] as [string, string]),
    ...s.source.map((v, i) => [v, accent[i]] as [string, string]),
  ].filter(([a, b]) => a.toLowerCase() !== b.toLowerCase());
}
export function pigmentPairs(
  r: Ramp | undefined,
  id: string,
): [string, string][] {
  if (!r) return [];
  const tone = pick(r.options, id);
  return r.source
    .map((a, i) => [a, tone.colors[i]] as [string, string])
    .filter(([a, b]) => a.toLowerCase() !== b.toLowerCase());
}
export function moduleDyes(
  c: Catalog,
  o: Outfit,
  slot: string,
): [string, string][] {
  if (slot === "head")
    return [...colorPairs(c, o), ...pigmentPairs(c.cosmetics?.lips, o.lips)];
  const hasHands = slot === "top" || slot === "onePiece";
  return [
    ...(!o.tattoos && (hasHands || slot === "bottom")
      ? (c.tattooCleanup ?? [])
      : []),
    ...(hasHands ? pigmentPairs(c.cosmetics?.nails, o.nails) : []),
  ];
}
export function recolor(rgba: Uint8ClampedArray, pairs: [string, string][]) {
  const map = new Map(
    pairs.map(([a, b]) => [parseInt(a.slice(1), 16), parseInt(b.slice(1), 16)]),
  );
  for (let i = 0; i < rgba.length; i += 4) {
    if (!rgba[i + 3]) continue;
    const n = map.get((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]);
    if (n !== undefined) {
      rgba[i] = n >> 16;
      rgba[i + 1] = (n >> 8) & 255;
      rgba[i + 2] = n & 255;
    }
  }
}
