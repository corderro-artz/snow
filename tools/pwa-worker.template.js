/* Generated with an exact, revisioned inventory of public build output only. */
const { files, required, version } = __SNOW_BUILD__;
const root = self.registration.scope;
const prefix = "snowglobe:" + encodeURIComponent(new URL(root).pathname) + ":";
const name = prefix + version;
const url = (file) => new URL(file, root).href;
const inflight = new Map();
async function store(file) {
  const cache = await caches.open(name),
    key = url(file);
  const hit = await cache.match(key);
  if (hit) return hit;
  if (!inflight.has(file)) {
    const task = (async () => {
      // A waiting/old shell must never receive a different edition's catalog or model.
      const response = await fetch(
        new Request(key, {
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
          integrity: files[file],
        }),
      );
      if (!response.ok || response.status !== 200)
        throw Error("Asset unavailable");
      try {
        await cache.put(key, response.clone());
      } catch (e) {
        // Serving a selected outfit still works online if disk storage is full.
        if (e?.name !== "QuotaExceededError") throw e;
      }
      return response;
    })();
    inflight.set(file, task);
    task.finally(() => inflight.delete(file)).catch(() => {});
  }
  return (await inflight.get(file)).clone();
}
async function requiredStore(file) {
  await store(file);
  if (!(await (await caches.open(name)).match(url(file))))
    throw Error("Insufficient offline storage");
}
async function batch(names, operation) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(3, names.length) }, async () => {
      while (i < names.length) await operation(names[i++]);
    }),
  );
}
self.addEventListener("install", (event) => {
  event.waitUntil(batch(required, requiredStore));
  // No skipWaiting: an already-running scene keeps its matching shell/catalog.
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith(prefix) && key !== name) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});
function fileFor(href) {
  const request = new URL(href);
  if (request.search || request.hash || !request.href.startsWith(root)) return;
  const file = request.href.slice(root.length);
  return Object.hasOwn(files, file) ? file : undefined;
}
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("Range")) return;
  const u = new URL(request.url);
  if (
    request.mode === "navigate" &&
    (u.origin + u.pathname === root ||
      u.origin + u.pathname === url("index.html"))
  ) {
    event.respondWith(store("index.html"));
    return;
  }
  const file = fileFor(request.url);
  if (file) event.respondWith(store(file));
});
self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!event.source?.url?.startsWith(root)) return;
  if (msg?.type === "SEEN" && Array.isArray(msg.urls)) {
    // Also cover the initial uncontrolled tab's previously loaded selection.
    const files = Array.from(
      new Set(
        msg.urls.slice(0, 120).flatMap((h) => {
          if (typeof h !== "string") return [];
          try {
            const f = fileFor(h);
            return f?.endsWith(".glb") ? [f] : [];
          } catch {
            return [];
          }
        }),
      ),
    );
    event.waitUntil(batch(files, store).catch(() => {}));
    return;
  }
  const port = event.ports[0];
  if (!port || (msg?.type !== "SAVE_ALL" && msg?.type !== "STATUS")) return;
  event.waitUntil(
    (async () => {
      try {
        const paths = Object.keys(files);
        if (msg.type === "SAVE_ALL") await batch(paths, requiredStore);
        const cache = await caches.open(name);
        const stored = new Set((await cache.keys()).map((k) => k.url));
        port.postMessage({
          ok: true,
          complete: paths.every((f) => stored.has(url(f))),
        });
      } catch {
        port.postMessage({ ok: false });
      }
    })(),
  );
});
