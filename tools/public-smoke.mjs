// Non-destructive: all training/storage occurs in an ephemeral browser profile.
import { chromium, expect } from "@playwright/test";
import { createHash } from "node:crypto";
const url = "https://ksho5.github.io/Vision-Factory/";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const tasks = process.argv.includes("--image-only")
    ? ["image"]
    : ["image", "motion"];
  const results = [];
  for (const task of tasks) {
    const response = await page.goto(url + "?line=" + task);
    expect(response.status()).toBe(200);
    const script = await page
      .locator("script[type=module]")
      .getAttribute("src");
    const js = await page.request.get(new URL(script, url).href);
    expect(js.ok()).toBeTruthy();
    const status = page.locator("#job");
    await page.locator("#train").click();
    await expect(status).toContainText("独立評価", { timeout: 120000 });
    await page.locator("#deploy").click();
    await expect(status).toContainText("配備完了");
    await page.reload();
    await page.locator("#load").click();
    await expect(status).toContainText("配備しました");
    const report = async () =>
      JSON.parse((await page.locator("#report").textContent()) || "{}");
    await expect
      .poll(async () => (await report()).line?.caught || 0, { timeout: 45000 })
      .toBeGreaterThan(0);
    const r = await report();
    if (!process.argv.includes("--image-only")) expect(r.task).toBe(task);
    if (task === "motion") expect(r.flipped).toBeGreaterThanOrEqual(85);
    results.push({
      task,
      script,
      sha256: createHash("sha256")
        .update(await js.body())
        .digest("hex"),
      independent: r.independent,
      afterReload: r.line,
    });
  }
  expect(errors).toEqual([]);
  console.log(
    JSON.stringify(
      { url, at: new Date(), browser: browser.version(), results },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
