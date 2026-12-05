import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { build } from "vite";
test("real RGB → CNN → saved model → matched production lot (two initializations)", async ({
  page,
  browser,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./?line=image");
  const status = page.locator("#job"),
    report = async () =>
      JSON.parse((await page.locator("#report").textContent()) || "{}");
  const snap = (name: string) =>
    page.screenshot({
      path: info.outputPath(name + ".jpg"),
      type: "jpeg",
      quality: 74,
    });
  await expect
    .poll(async () => (await report()).line?.leak ?? 0, { timeout: 15000 })
    .toBeGreaterThan(0);
  await snap("start");
  await page.locator("#load").click();
  await expect(status).toContainText("読込失敗");
  const results = [];
  for (let i = 0; i < 2; i++) {
    await page.locator("#train").click();
    await expect(status).toContainText("学習中", { timeout: 60000 });
    if (i === 0) {
      await page.locator("#pause").click();
      const pin = page.locator(".pin").first();
      const left = await pin.evaluate((node) => node.style.left);
      await page.mouse.move(440, 390);
      await page.mouse.down();
      await page.mouse.move(515, 420, { steps: 3 });
      await page.mouse.up();
      await page.mouse.wheel(0, -60);
      await expect
        .poll(() => pin.evaluate((node) => node.style.left))
        .not.toBe(left);
      await page.locator("#home").click();
      await expect
        .poll(() => pin.evaluate((node) => node.style.left))
        .toBe(left);
      await snap("training");
      await page.locator("#pause").click();
    }
    await expect(status).toContainText("独立評価", { timeout: 60000 });
    if (i === 1) {
      // Abort the real overwrite transaction after staging its write.
      await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args) {
          const req = put.apply(this, args);
          this.transaction.abort();
          IDBObjectStore.prototype.put = put;
          return req;
        };
      });
      await page.locator("#deploy").click();
      await expect(status).toContainText("配備失敗");
      await expect(page.locator("#mode")).toContainText("v1");
      await page.locator("#load").click();
      await expect(status).toContainText("保存モデルを配備しました");
    }
    await page.locator("#deploy").click();
    await expect(status).toContainText("配備完了");
    await expect
      .poll(
        async () => {
          const r = await report();
          return r.modelVersion === (i === 0 ? 1 : 3) ? r.line.total : 0;
        },
        { timeout: 45000 },
      )
      .toBe(24);
    // Compare steady residency, not a sample taken with a live output tensor
    // between predict() and await data(). Pause new requests and let it drain.
    await page.locator("#pause").click();
    await expect.poll(async () => (await report()).tensors).toBe(4);
    const r = await report();
    results.push(r);
    await writeFile(
      info.outputPath("measurements.json"),
      JSON.stringify({ browser: browser.version(), results }, null, 2),
    );
    expect(r.delta).toBeGreaterThan(0);
    expect(r.reloadDifference).toBeLessThan(1e-5);
    expect(r.independent.balanced).toBeGreaterThanOrEqual(0.9);
    expect(r.bypass.leak).toBeGreaterThan(0);
    expect(r.line.good).toBeGreaterThanOrEqual(0.8 * r.bypass.good);
    expect(r.line.leak).toBeLessThanOrEqual(0.5 * r.bypass.leak);
    expect(r.line.unknown).toBe(0);
    await snap("deployed");
    await page.locator("#pause").click();
  }
  expect(results[0].seed).not.toBe(results[1].seed);
  expect(results[1].tensors).toBe(results[0].tensors);
  await page.locator("#train").click();
  await expect(status).toContainText("学習中", { timeout: 60000 });
  await page.locator("#cancel").click();
  await expect(status).toContainText("取り消しました");
  await expect
    .poll(async () => (await report()).tensors)
    .toBe(results[1].tensors);
  await page.reload();
  await page.locator("#load").click();
  await expect(status).toContainText("配備しました");
  await page.locator("#threshold").focus();
  await page.keyboard.press("Home");
  await expect(page.locator("#value")).toHaveText("0.00");
  await expect
    .poll(async () => (await report()).line.falseHold, { timeout: 15000 })
    .toBeGreaterThan(0);
  const output = await build({
    configFile: false,
    logLevel: "silent",
    build: {
      write: false,
      lib: { entry: "tests/probe.ts", name: "Probe", formats: ["iife"] },
    },
  });
  const bundle = Array.isArray(output) ? output[0] : output;
  if (!("output" in bundle)) throw Error("No probe bundle");
  await page.route("**/probe.js", (r) =>
    r.fulfill({ contentType: "text/javascript", body: bundle.output[0].code }),
  );
  await page.route("**/probe.html", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<body><script src="probe.js"></script></body>',
    }),
  );
  await page.goto("probe.html");
  await expect(page.locator("body")).toContainText("identical");
  const probe = JSON.parse(await page.locator("body").innerText());
  expect(probe).toMatchObject({
    identical: true,
    sameRoute: true,
    pass: "ship",
    hold: "hold",
  });
  expect(probe.score).toBe(probe.other);
  await writeFile(info.outputPath("probe.json"), JSON.stringify(probe));
  expect(errors).toEqual([]);
});
