import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
// Keep the CI software-rendered view smaller; camera render targets and every
// physical inference/training/lot requirement stay identical.
if (process.env.CI) test.use({ viewport: { width: 1024, height: 720 } });
test("both real directions, independent groups, sequence diagnostic, same-model capacity replay and reload", async ({
  page,
  browser,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./?line=motion");
  const job = page.locator("#job");
  const report = async () =>
    JSON.parse((await page.locator("#report").textContent()) || "{}");
  const seeds = [];
  for (let i = 0; i < 2; i++) {
    await page.locator("#train").click();
    await expect(job).toContainText("独立評価", { timeout: 90000 });
    if (i === 1) {
      // corrupt ONLY the just-written staging record; atomic live key must survive.
      await page.evaluate(() => {
        const orig = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, key) {
          IDBObjectStore.prototype.put = orig;
          return orig.call(this, { ...value, modelTopology: {} }, key);
        };
      });
      await page.locator("#deploy").click();
      await expect(job).toContainText("配備失敗");
      await page.locator("#load").click();
      await expect(job).toContainText("配備しました");
      await expect.poll(async () => (await report()).seed).toBe(31);
    }
    await page.locator("#deploy").click();
    await expect(job).toContainText("配備完了");
    await expect.poll(async () => (await report()).seed).toBe(31 + i);
    const r = await report();
    expect(r.delta).toBeGreaterThan(0);
    expect(r.independent.balanced).toBeGreaterThanOrEqual(0.85);
    expect(r.single.balanced).toBe(0.5);
    expect(r.flipped).toBeGreaterThanOrEqual(85);
    expect(r.classic.balanced).toBeGreaterThan(0.8);
    seeds.push(r);
  }
  const lots = [];
  await page.locator("summary").click();
  for (const power of ["1", "1024"]) {
    await page.selectOption("#power", power);
    await page.locator("#replay").click();
    await expect
      .poll(async () => {
        const r = await report();
        return [r.lotFirst, r.power];
      })
      .toEqual([0, Number(power)]);
    await expect
      .poll(
        async () => {
          const r = await report();
          return r.power === Number(power) && r.lotFirst === 0
            ? r.line.total
            : 0;
        },
        { timeout: process.env.CI ? 100000 : 65000 },
      )
      .toBe(24);
    const r = await report();
    lots.push(r);
    expect(r.lotFirst).toBe(0);
    expect(r.processed).toBeGreaterThanOrEqual(24);
    if (power === "1") {
      expect(r.line.deadline).toBe(24);
      expect(r.line.good).toBe(0);
    } else {
      expect(r.line.deadline).toBe(0);
      expect(r.line.good).toBe(r.bypass.good);
      expect(r.line.leak).toBe(0);
    }
    await page.locator("summary").click();
    await page.locator("aside").evaluate((el) => el.scrollTo(0, 0));
    await expect(page.locator("#last")).toContainText("4/4枚");
    await page.screenshot({
      path: info.outputPath(power === "1" ? "low.jpg" : "motion.jpg"),
      quality: 74,
    });
    if (power === "1") await page.locator("summary").click();
  }
  await writeFile(
    info.outputPath("motion.json"),
    JSON.stringify({ browser: browser.version(), seeds, lots }, null, 2),
  );
  await page.reload();
  await page.locator("#load").click();
  await expect(job).toContainText("配備しました");
  await expect.poll(async () => (await report()).seed).toBe(32);
  await page.locator('a[href="?line=image"]').click();
  await page.locator("#load").click();
  await expect(job).toContainText("読込失敗");
  await page.locator("#train").click();
  await expect(job).toContainText("独立評価", { timeout: 90000 });
  await page.locator("#deploy").click();
  await expect(job).toContainText("配備完了");
  await page.locator('a[href="?line=motion"]').click();
  await page.locator("#load").click();
  await expect(job).toContainText("配備しました");
  await expect.poll(async () => (await report()).seed).toBe(32);
  expect(errors).toEqual([]);
});
