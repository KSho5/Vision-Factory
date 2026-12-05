import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  // CI may run WebGL2 in software; wall-clock speed is not a game score.
  timeout: process.env.CI ? 360000 : 180000,
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:4173/factory/",
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      executablePath: process.env.CHROME_PATH,
      args: ["--enable-unsafe-swiftshader"],
    },
  },
  webServer: {
    command:
      "npm run preview -- --base=/factory/ --host 127.0.0.1 --port 4173 --strictPort",
    url: "http://127.0.0.1:4173/factory/",
    reuseExistingServer: false,
  },
});
