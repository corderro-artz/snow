// A display-only pose in the uncovered part of our orthographic camera.
// Simulation state and camera dimensions never change when opening the picker.
export function fittingFrame(
  w: number,
  h: number,
  panel: { left: number; top: number },
) {
  if (w <= 0 || h <= 0) return null;
  const sheet = panel.left < w * 0.2 && panel.top > h * 0.22;
  const areaW = sheet ? w : panel.left;
  const areaH = sheet ? panel.top : h;
  if (areaW < 48 || areaH < 60) return null;
  const pixels = Math.min(areaH * 0.82, areaW * 1.62, h * 0.73);
  return { x: (areaW - w) / h, y: 1 - areaH / h, scale: (2 * pixels) / h };
}
