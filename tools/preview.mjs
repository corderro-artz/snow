import { serve } from "./preview-core.mjs";
const args = process.argv.slice(2);
const portArgs = args.filter((a) => /^--port=\d+$/.test(a));
if (
  args.some((a) => a !== "--lan" && !/^--port=\d+$/.test(a)) ||
  portArgs.length > 1
)
  throw Error("Use --lan or --port=4175.");
const port = portArgs.length ? Number(portArgs[0].slice(7)) : 4173;
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw Error("Choose an unprivileged local port (1024–65535).");
serve({ host: args.includes("--lan") ? "0.0.0.0" : "127.0.0.1", port });
