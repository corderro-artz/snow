import {
  clamp,
  finite,
  responseValue,
  defaultResponse,
  DEFAULT_FLAKES,
  MAX_FLAKES,
  type FloatMode,
  type Response,
} from "./physics";
export const wallpapers = [
  "aurora",
  "frost",
  "rose",
  "evergreen",
  "bokeh",
] as const;
export type Wallpaper = (typeof wallpapers)[number];
export const palettes = ["mixed", "white", "pink", "blue", "custom"] as const;
export type Palette = (typeof palettes)[number];
export const SNOW_MAX = MAX_FLAKES,
  PREF_KEY = "snowglobe.settings.v2";
export type Preferences = {
  deviceMotion: boolean;
  freeRoll: boolean;
  floatMode: FloatMode;
  response: Response;
  snow: number;
  ground: number;
  palette: Palette;
  custom: string;
  wallpaper: Wallpaper;
};
export const defaults: Preferences = {
  deviceMotion: true,
  freeRoll: true,
  floatMode: "free",
  response: { ...defaultResponse },
  snow: DEFAULT_FLAKES,
  ground: 45,
  palette: "mixed",
  custom: "#eac9f1",
  wallpaper: "aurora",
};
export const paletteColors: Record<Exclude<Palette, "custom">, string[]> = {
  mixed: ["#fffdf6", "#f9d5e7", "#cfe8ff"],
  white: ["#fffdf6"],
  pink: ["#f9d5e7"],
  blue: ["#cfe8ff"],
};
export function snowColors(p: Preferences) {
  return p.palette === "custom" ? [p.custom] : paletteColors[p.palette];
}
export function parsePreferences(value: unknown): Preferences {
  const p = (
    value && typeof value === "object" ? value : {}
  ) as Partial<Preferences>;
  return {
    deviceMotion:
      typeof p.deviceMotion === "boolean"
        ? p.deviceMotion
        : defaults.deviceMotion,
    freeRoll: typeof p.freeRoll === "boolean" ? p.freeRoll : defaults.freeRoll,
    floatMode: p.floatMode === "center" ? "center" : "free",
    response: {
      tilt: responseValue(p.response?.tilt),
      shake: responseValue(p.response?.shake),
      drag: responseValue(p.response?.drag),
      roll: responseValue(p.response?.roll),
    },
    snow: finite(p.snow)
      ? Math.round(clamp(p.snow, 0, SNOW_MAX) / 50) * 50
      : defaults.snow,
    ground: finite(p.ground)
      ? Math.round(clamp(p.ground, 0, 100) / 5) * 5
      : defaults.ground,
    palette: palettes.includes(p.palette!) ? p.palette! : defaults.palette,
    custom:
      typeof p.custom === "string" && /^#[a-f0-9]{6}$/i.test(p.custom)
        ? p.custom
        : defaults.custom,
    wallpaper: wallpapers.includes(p.wallpaper!)
      ? p.wallpaper!
      : defaults.wallpaper,
  };
}
export function getPreferences() {
  try {
    return parsePreferences(
      JSON.parse(localStorage.getItem(PREF_KEY) ?? "null"),
    );
  } catch {
    return { ...defaults };
  }
}
export function savePreferences(p: Preferences) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* blocked storage still works for session */
  }
}
