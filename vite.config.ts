import { installableGlobe } from "./tools/pwa.mjs";
import { defineConfig } from "vite";
import { publicAssets } from "./tools/public-assets.mjs";
export default defineConfig({
  base: "./",
  publicDir: false,
  server: {
    host: "127.0.0.1",
    fs: {
      strict: true,
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/.local-assets/**",
        "**/private/**",
        "**/.qa/**",
        "**/*.{cbk,rcp,igt,tin}",
      ],
    },
  },
  plugins: [
    {
      name: "approved-gift-assets",
      generateBundle() {
        return publicAssets(process.cwd(), this);
      },
      configureServer() {
        throw Error(
          "Source serving is disabled. Use npm run dev for the dist-only preview.",
        );
      },
    },
    installableGlobe(),
  ],
  build: { target: "es2022", chunkSizeWarningLimit: 850 },
});
