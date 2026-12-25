import { finite, screenSpace, tilt, vec, type V } from "./physics";
type Gate = { requestPermission?: () => Promise<string> };
export function startMotion(
  onTilt: (g: V) => void,
  onShake: () => void,
  onState: (s: string) => void,
  shakeGain: () => number = () => 1,
) {
  let lastShake = -Infinity,
    lastOri = -Infinity,
    baseline: V | undefined,
    valid = false,
    linearOnly = false,
    enabled = false,
    turn = 0,
    timer = 0;
  const angle = () =>
    screen.orientation?.angle ??
    ((window as Window & { orientation?: number }).orientation || 0);
  const seen = () => {
    if (!valid) {
      valid = true;
      clearTimeout(timer);
      onState("on");
    }
  };
  const ori = (event: DeviceOrientationEvent) => {
    if (!finite(event.beta) || !finite(event.gamma)) return;
    seen();
    lastOri = performance.now();
    onTilt(tilt(event.beta, event.gamma, angle()));
  };
  const motion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity,
      b = e.acceleration;
    let intensity = 0;
    const now = performance.now();
    if (a && finite(a.x) && finite(a.y) && finite(a.z)) {
      const v = vec(a.x, a.y, a.z);
      if (!baseline) baseline = { ...v };
      intensity = Math.hypot(
        v.x - baseline.x,
        v.y - baseline.y,
        v.z - baseline.z,
      );
      for (const k of ["x", "y", "z"] as const)
        baseline[k] += (v[k] - baseline[k]) * 0.11;
      if (now - lastOri > 900) {
        const n = Math.hypot(baseline.x, baseline.y, baseline.z);
        if (n > 2) {
          seen();
          onTilt(
            screenSpace(
              vec(-baseline.x / n, -baseline.y / n, -baseline.z / n),
              angle(),
            ),
          );
        }
      }
    }
    if (b && finite(b.x) && finite(b.y) && finite(b.z)) {
      linearOnly = true;
      intensity = Math.hypot(b.x, b.y, b.z);
    }
    const sensitivity = shakeGain();
    if (
      Number.isFinite(sensitivity) &&
      sensitivity > 0 &&
      intensity > 11 / Math.sqrt(Math.max(0.2, Math.min(2, sensitivity))) &&
      now - lastShake > 680
    ) {
      onShake();
      lastShake = now;
    }
  };
  function stop() {
    ++turn;
    enabled = false;
    valid = false;
    linearOnly = false;
    baseline = undefined;
    lastOri = -Infinity;
    clearTimeout(timer);
    window.removeEventListener("deviceorientation", ori);
    window.removeEventListener("devicemotion", motion);
  }
  async function enable() {
    stop();
    const id = turn;
    if (!window.isSecureContext) {
      onState("insecure");
      return;
    }
    const o = window.DeviceOrientationEvent as unknown as Gate | undefined,
      m = window.DeviceMotionEvent as unknown as Gate | undefined;
    if (!o && !m) {
      onState("unavailable");
      return;
    }
    const ask = (api: Gate | undefined) =>
      !api
        ? Promise.resolve(false)
        : api.requestPermission
          ? api
              .requestPermission()
              .then((v) => v === "granted")
              .catch(() => false)
          : Promise.resolve(true);
    onState("waiting");
    try {
      const [go, gm] = await Promise.all([ask(o), ask(m)]);
      if (id !== turn) return;
      if (!go && !gm) {
        onState("denied");
        return;
      }
      enabled = true;
      if (go) window.addEventListener("deviceorientation", ori);
      if (gm) window.addEventListener("devicemotion", motion);
      timer = window.setTimeout(() => {
        if (!valid) {
          if (linearOnly) {
            onState("shake");
          } else {
            stop();
            onState("unavailable");
          }
        }
      }, 3000);
    } catch {
      if (turn === id) onState("denied");
    }
  }
  return {
    enable,
    stop,
    get enabled() {
      return enabled;
    },
    get trackingTilt() {
      return valid;
    },
  };
}
