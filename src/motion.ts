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
    needsOrientationGesture = false,
    needsMotionGesture = false,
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
    needsOrientationGesture = false;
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
      needsMotionGesture = false;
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
      needsMotionGesture = false;
      if (!linearOnly && !valid) onState("shake");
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
    needsOrientationGesture = needsMotionGesture = false;
    valid = false;
    linearOnly = false;
    baseline = undefined;
    lastOri = -Infinity;
    clearTimeout(timer);
    window.removeEventListener("deviceorientation", ori);
    window.removeEventListener("devicemotion", motion);
  }
  const apis = () => ({
    orientation: window.DeviceOrientationEvent as unknown as Gate | undefined,
    motion: window.DeviceMotionEvent as unknown as Gate | undefined,
  });
  function attach(orientation: boolean, acceleration: boolean) {
    enabled = true;
    if (orientation) window.addEventListener("deviceorientation", ori);
    if (acceleration) window.addEventListener("devicemotion", motion);
  }
  // Passive subscriptions never call a permission API. Some devices deliver
  // previously authorized readings immediately; others require a trusted tap.
  function arm() {
    stop();
    if (!window.isSecureContext) return onState("insecure");
    const { orientation: o, motion: m } = apis();
    if (!o && !m) return onState("unavailable");
    needsOrientationGesture = typeof o?.requestPermission === "function";
    needsMotionGesture = typeof m?.requestPermission === "function";
    attach(!!o, !!m);
    onState(needsOrientationGesture || needsMotionGesture ? "gesture" : "auto");
  }
  async function enable() {
    stop();
    const id = turn;
    if (!window.isSecureContext) {
      onState("insecure");
      return;
    }
    const { orientation: o, motion: m } = apis();
    if (!o && !m) {
      onState("unavailable");
      return;
    }
    // Invoke both methods before the first await, in the activating gesture.
    const ask = async (api: Gate | undefined) => {
      try {
        return (
          !!api &&
          (!api.requestPermission ||
            (await api.requestPermission()) === "granted")
        );
      } catch {
        return false;
      }
    };
    onState("waiting");
    try {
      const [go, gm] = await Promise.all([ask(o), ask(m)]);
      if (id !== turn) return;
      if (!go && !gm) {
        onState("denied");
        return;
      }
      attach(go, gm);
      timer = window.setTimeout(() => {
        if (!valid) {
          if (linearOnly) {
            onState("shake");
          } else {
            // Slow/temporarily sleeping sensors can still produce a first
            // reading after this. Leave drag available AND keep listening.
            onState("auto");
          }
        }
      }, 3000);
    } catch {
      if (turn === id) onState("denied");
    }
  }
  return {
    arm,
    enable,
    stop,
    get needsGesture() {
      return needsOrientationGesture || needsMotionGesture;
    },
    get enabled() {
      return enabled;
    },
    get trackingTilt() {
      return valid;
    },
  };
}
