import { defineConfig } from "@playwright/test";
const publicYard = process.env.VF_PUBLIC === "1";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  // CI may run WebGL2 in software; wall-clock speed is not a game score.
  timeout: process.env.CI ? 360000 : 180000,
  workers: 1,
  use: {
    baseURL: publicYard
      ? "https://ksho5.github.io/Vision-Factory/"
      : "http://127.0.0.1:4173/Vision-Factory/",
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      executablePath: process.env.CHROME_PATH,
      args: ["--enable-unsafe-swiftshader"],
    },
  },
  webServer: publicYard
    ? undefined
    : {
        command:
          "npm run preview -- --base=/Vision-Factory/ --host 127.0.0.1 --port 4173 --strictPort",
        url: "http://127.0.0.1:4173/Vision-Factory/",
        reuseExistingServer: false,
      },
});
