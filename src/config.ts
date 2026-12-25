export type State = { id: string; label: string; model: string };
export type Keepsake = {
  assetLabel: string;
  states: State[];
  wardrobe?: string;
  goodies?: string;
};
export const fallback: Keepsake = {
  assetLabel: "Voxel figure",
  states: [
    {
      id: "straight-heart-jeans",
      label: "Straight / Heart tank / Ripped jeans",
      model: "models/straight-heart-jeans.glb",
    },
  ],
};
export function parseConfig(value: unknown): Keepsake {
  if (!value || typeof value !== "object") return fallback;
  const data = value as Record<string, unknown>;
  const result = { ...fallback };
  if (typeof data.assetLabel === "string" && data.assetLabel.trim())
    result.assetLabel = data.assetLabel.slice(0, 100);
  const states = Array.isArray(data.states)
    ? data.states.filter(
        (s: State) =>
          s &&
          typeof s.id === "string" &&
          typeof s.label === "string" &&
          typeof s.model === "string" &&
          /^models\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.glb$/i.test(s.model),
      )
    : [];
  const ids = new Set<string>();
  if (states.length)
    result.states = states
      .filter((s) => !ids.has(s.id) && ids.add(s.id))
      .slice(0, 32);
  if (data.goodies === "goodies.json") result.goodies = "goodies.json";
  if (data.wardrobe === "wardrobe.json") result.wardrobe = "wardrobe.json";
  return result;
}
export async function loadConfig(): Promise<Keepsake> {
  try {
    const r = await fetch(new URL("keepsake.json", document.baseURI));
    if (!r.ok) throw Error();
    return parseConfig(await r.json());
  } catch {
    return fallback;
  }
}
