import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  retries: 0,
  timeout: 35000,
  reporter: "list",
  use: {
    // Most tests deliberately mock network faults; the PWA suite tests real workers.
    serviceWorkers: "block",
    baseURL: "http://127.0.0.1:49771/snow/",
    headless: true,
    channel: process.platform === "win32" ? "msedge" : undefined,
    launchOptions: {
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  },
  webServer: {
    command: "node tools/preview-pages.mjs",
    url: "http://127.0.0.1:49771/snow/",
    reuseExistingServer: false,
    timeout: 15000,
  },
});
