// Deliberately do not expose a Vite source server. Watch and serve only release assets.
import { build } from "vite";
import { serve } from "./preview-core.mjs";
const watcher = await build({ build: { watch: {} } });
let up = false;
watcher.on("event", (event) => {
  if (event.code === "END" && !up) {
    up = true;
    serve();
  }
  if (event.code === "ERROR")
    console.error(event.error?.message ?? "Build error");
});
