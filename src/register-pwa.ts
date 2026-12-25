// Progressive enhancement only: no service worker is needed for the live scene.
const options = document.querySelector<HTMLDetailsElement>("#pwa-options");
const save = document.querySelector<HTMLButtonElement>("#pwa-save");
const status = document.querySelector<HTMLElement>("#pwa-status");
const help = document.querySelector<HTMLElement>("#pwa-help");
const standalone =
  matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
if (
  isSecureContext &&
  "serviceWorker" in navigator &&
  options &&
  save &&
  status &&
  help
) {
  const root = new URL("./", document.baseURI);
  options.hidden = false;
  save.disabled = true;
  if (standalone)
    help.textContent =
      "Installed. Previously worn looks are available offline.";
  status.textContent = "Preparing offline access…";
  const ask = (worker: ServiceWorker, type: string, ms: number) =>
    new Promise<{ ok: boolean; complete?: boolean }>((resolve, reject) => {
      const channel = new MessageChannel();
      const cancel = window.setTimeout(() => {
        channel.port1.close();
        reject(Error("Timed out"));
      }, ms);
      channel.port1.onmessage = (e) => {
        clearTimeout(cancel);
        channel.port1.close();
        resolve(e.data);
      };
      worker.postMessage({ type }, [channel.port2]);
    });
  async function init() {
    const reg = await navigator.serviceWorker.register(new URL("sw.js", root), {
      scope: root.href,
      updateViaCache: "none",
    });
    const worker = await new Promise<ServiceWorker>((resolve, reject) => {
      const timeout = window.setTimeout(
        () => reject(Error("Offline setup timed out")),
        60000,
      );
      const installing = reg.installing;
      const failed = () => {
        if (!reg.active && installing?.state === "redundant") {
          clearTimeout(timeout);
          reject(Error("Offline setup failed"));
        }
      };
      installing?.addEventListener("statechange", failed);
      failed();
      navigator.serviceWorker.ready.then((ready) => {
        clearTimeout(timeout);
        installing?.removeEventListener("statechange", failed);
        if (ready.active) resolve(ready.active);
        else reject(Error("Worker unavailable"));
      }, reject);
    });
    if (!worker || !save || !status) return;
    const seen = () =>
      worker.postMessage({
        type: "SEEN",
        urls: performance
          .getEntriesByType("resource")
          .map((r) => r.name)
          .filter((u) => u.startsWith(root.href) && u.endsWith(".glb")),
      });
    seen(); // An initial visit can select parts before the worker starts controlling requests.
    navigator.serviceWorker.addEventListener("controllerchange", seen, {
      once: true,
    });
    const state = await ask(worker, "STATUS", 8000);
    if (!state.ok) throw Error("Status unavailable");
    save.disabled = !!state.complete;
    status.textContent = state.complete
      ? "All looks saved on this device."
      : "The original look and previously used items are cached. Save every look and goodie for offline play.";
    save.addEventListener("click", async () => {
      save.disabled = true;
      status.textContent = "Saving the wardrobe on this device…";
      try {
        const result = await ask(
          navigator.serviceWorker.controller ?? worker,
          "SAVE_ALL",
          180000,
        );
        if (!result.ok || !result.complete) throw Error("Not saved");
        status.textContent = "All looks saved on this device.";
      } catch {
        save.disabled = false;
        status.textContent =
          "Wardrobe not fully saved. Reconnect, check available storage, and try again.";
      }
    });
    const pending = () => {
      if (reg.waiting && status)
        status.textContent =
          "Update ready. Close all Snowglobe windows and reopen for the new version.";
    };
    pending();
    reg.addEventListener("updatefound", () =>
      reg.installing?.addEventListener("statechange", pending),
    );
  }
  init().catch(() => {
    save.disabled = true;
    status.textContent =
      "Offline saving is unavailable in this browser. You can still use the snowglobe online.";
  });
}
export {};
