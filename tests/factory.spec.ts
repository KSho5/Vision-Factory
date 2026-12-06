import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { advance, type Factory } from "../src/factory";
import { writeFile } from "node:fs/promises";
async function open(p: Page) {
  p.on("dialog", (d) => d.accept());
  await p.goto("./");
  await expect(p.locator("#cash")).toContainText("CR");
  await p.locator("#pause").click();
  await expect(p.locator("#pause")).toContainText("再開");
}
const tile = (p: Page, i: number) => p.locator(`[data-i="${i}"]`);
// Anchors expose projected positions/labels for keyboard access, not HTML hit targets.
// All construction in this regression uses the same canvas pointer path as play.
async function point(p: Page, i: number, click = false) {
  const field = (await p.locator("#yard").boundingBox())!;
  let pos = async () => {
    const b = (await tile(p, i).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  let { x, y } = await pos();
  if (
    x < field.x + 12 ||
    x > field.x + field.width - 12 ||
    y < field.y + 56 ||
    y > field.y + field.height - 32
  ) {
    await p.mouse.move(field.x + field.width / 2, field.y + field.height / 2);
    for (let j = 0; j < 3; j++) await p.mouse.wheel(0, 240);
    await p.waitForTimeout(160);
    ({ x, y } = await pos());
  }
  await p.mouse.move(x, y);
  if (click) await p.mouse.click(x, y);
}
async function put(p: Page, name: string, i: number) {
  const button = p.locator("#palette button").filter({ hasText: name });
  if (!(await button.isVisible())) await p.locator("#all").click();
  await button.click();
  // The drawer gives its width back to the scene; wait for projection at the new size.
  await p.evaluate(
    () =>
      new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      ),
  );
  await point(p, i, true);
  await expect(tile(p, i)).toHaveAttribute("aria-label", new RegExp(name));
}
async function shot(p: Page, t: TestInfo, name: string) {
  await p.screenshot({
    path: t.outputPath(name + ".jpg"),
    quality: 78,
    fullPage: true,
  });
}
async function beforeInspection(p: Page, t: TestInfo) {
  await open(p);
  await shot(p, t, "01-start");
  await p.locator("#next").click();
  await point(p, 38);
  await shot(p, t, "02-preview");
  await p.locator("#rotate").click();
  await put(p, "精錬炉", 38);
  await p.locator("#speed").click();
  await p.locator("#speed").click();
  await p.locator("#pause").click();
  await expect(tile(p, 37)).toHaveClass(/jam/);
  await shot(p, t, "03-blocked");
  await p.locator("#inspect").click();
  await point(p, 38, true);
  for (let i = 0; i < 3; i++) await p.locator("#rotate").click();
  await expect(p.locator("#goal")).toContainText("部品を出荷", {
    timeout: 60000,
  });
  await put(p, "加工機", 40);
  await expect(p.locator("#inspectionButton")).toBeVisible({ timeout: 60000 });
  await shot(p, t, "04-parts");
}
test("guide is optional: panels isolate input and the unlocked catalogue remains available", async ({
  page: p,
}) => {
  await open(p);
  await p.setViewportSize({ width: 1280, height: 720 });
  const cash = await p.locator("#cash").textContent();
  await p.locator("#guide").click();
  await expect(p.locator("#next")).toBeHidden();
  await p.locator("#all").click();
  await expect(p.locator("#palette button:visible")).toHaveText([
    /ベルト/,
    /精錬炉/,
    /分岐器/,
    /採掘機/,
    /出荷港/,
    /発電機/,
  ]);
  await p.locator("#helpButton").click();
  await p.locator("#help p").first().click();
  expect(await p.locator("#cash").textContent()).toBe(cash);
  expect(
    await p.evaluate(
      () => document.documentElement.scrollHeight <= innerHeight,
    ),
  ).toBeTruthy();
  await p.locator("#closePanel").click();
  await put(p, "精錬炉", 38);
  await p.locator("#guide").click();
  await expect(p.locator("#next")).toHaveText("運転を再開");
  await p.locator("#next").click();
  await expect(p.locator("#goal")).toContainText("板を出荷", {
    timeout: 20000,
  });
  // Build a side bay without the goal card: drag its return into a live belt,
  // then turn the feed only after the new outlet is ready.
  await p.locator("#guide").click();
  await p.locator("#speed").click();
  await expect(p.locator("#goal")).toContainText("部品を出荷", {
    timeout: 30000,
  });
  await put(p, "加工機", 52);
  await put(p, "ベルト", 51);
  await point(p, 53);
  await p.mouse.down();
  await point(p, 54);
  await point(p, 42);
  await p.mouse.up();
  await expect(tile(p, 54)).toHaveText("↑");
  await p.locator("#inspect").click();
  await point(p, 39, true);
  await p.locator("#rotate").click();
  await expect(p.locator("#inspectionButton")).toBeVisible({ timeout: 30000 });
  await p.locator("#guide").click();
  await expect(p.locator("#next")).toHaveText("試験品を比べる");
});
test("continuous bent belt merges a second mine and feeds a fork", async ({
  page: p,
}, t) => {
  await open(p);
  await put(p, "採掘機", 13);
  await p.locator("#palette button").filter({ hasText: "ベルト" }).click();
  await point(p, 14);
  await p.mouse.down();
  await point(p, 15);
  await point(p, 27);
  await p.mouse.up();
  await expect(tile(p, 15)).toHaveText("↓");
  await expect(tile(p, 27)).toHaveText("↓");
  // Turn the palette east again, then send the side branch to a second port.
  for (let i = 0; i < 3; i++) await p.locator("#rotate").click();
  await put(p, "分岐器", 40);
  await put(p, "出荷港", 52);
  await p.locator("#speed").click();
  await p.locator("#speed").click();
  await p.locator("#pause").click();
  await expect(p.locator("#stats")).toContainText(/鉱石 [2-9][0-9]/, {
    timeout: 20000,
  });
  await p.locator("#pause").click();
  const end = await save(p);
  expect(end.cells[52]!.entered).toBeGreaterThan(0);
  expect(end.cells[27]!.entered).toBeGreaterThan(0);
  await shot(p, t, "fork-and-merge");
});
test("fast stroke stops at an obstacle; cancel, pan, zoom and resize never buy a machine", async ({
  page: p,
}) => {
  await open(p);
  await p.setViewportSize({ width: 1280, height: 720 });
  await put(p, "発電機", 33);
  await p.locator("#palette button").filter({ hasText: "ベルト" }).click();
  await point(p, 25);
  await p.mouse.down();
  await point(p, 34);
  await p.mouse.up();
  for (let i = 25; i < 33; i++)
    await expect(tile(p, i)).toHaveAttribute("aria-label", /ベルト/);
  await expect(tile(p, 34)).toHaveAttribute("aria-label", /空地/);
  const before = await save(p);
  await p.keyboard.down("Shift");
  await point(p, 57);
  await p.mouse.down();
  await p.mouse.move(770, 360);
  await p.mouse.up();
  await p.keyboard.up("Shift");
  await p.mouse.wheel(0, -145);
  await p.locator("#reset").click();
  await p.locator("#palette button").filter({ hasText: "精錬炉" }).click();
  await point(p, 58);
  await p.mouse.down();
  await p.keyboard.press("Escape");
  await p.mouse.up();
  expect((await save(p)).cash).toBe(before.cash);
  await put(p, "精錬炉", 58);
  await p.locator("#remove").click();
  await point(p, 58, true);
  await expect(tile(p, 58)).toHaveAttribute("aria-label", /空地/);
  expect((await save(p)).cash).toBe(before.cash);
});
test("an unaffordable ghost refuses the same purchase and refund restores eligibility", async ({
  page: p,
}) => {
  await open(p);
  for (const i of [49, 51, 53, 55, 57]) await put(p, "発電機", i);
  await p.locator("#palette button").filter({ hasText: "精錬炉" }).click();
  await point(p, 39);
  await expect(p.locator("#preview")).toContainText("資金不足");
  await point(p, 39, true);
  await expect(tile(p, 39)).toHaveAttribute("aria-label", /ベルト/);
  await p.locator("#remove").click();
  await point(p, 57, true);
  await put(p, "精錬炉", 39);
});
async function readSaved(p: Page): Promise<Factory> {
  return await p.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("vision-factory", 1);
        req.onsuccess = () => {
          const db = req.result;
          const get = db
            .transaction("models")
            .objectStore("models")
            .get("yard.image.rgb24.cnn.v1");
          get.onsuccess = () => {
            db.close();
            resolve(get.result.state);
          };
          get.onerror = () => reject(get.error);
        };
      }),
  );
}
async function save(p: Page) {
  await p.locator("#save").click();
  await expect(p.locator("#notice")).toContainText("保存");
  return readSaved(p);
}
test("freely built line: blockage, real CNN, quality lot, expansion and revisit", async ({
  page: p,
}, t) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await beforeInspection(p, t);
  await p.locator("#pause").click();
  await put(p, "画像ゲート", 42);
  await put(p, "廃棄箱", 54);
  await put(p, "計算ノード", 66);
  await p.locator("#pause").click();
  await p.locator("#inspectionButton").click();
  await p.locator("#train").click();
  await put(p, "出荷港", 17);
  await p.locator("#inspectionButton").click();
  // WebGL readbacks and eight real CPU epochs share the hosted runner. This
  // wall-clock allowance does not relax the in-game deadline or lot assertions.
  await expect(p.locator("#deploy")).toBeEnabled({
    timeout: process.env.CI ? 240000 : 120000,
  });
  await p.locator("#pause").click();
  const start = await save(p);
  const evaluation = await p.locator("#job").innerText();
  await p.locator("#deploy").click();
  await expect(p.locator("#job")).toContainText("配備完了");
  await p.locator("#archiveButton").click();
  await p.locator("#order").click();
  await p.locator("#pause").click();
  await expect(p.locator("#lot")).toContainText("品質契約達成", {
    timeout: 60000,
  });
  await p.locator("#pause").click();
  const won = await save(p),
    baseline = structuredClone(start);
  // Same unfinished cargo, machines and production seed, no learned model.
  while (baseline.tick < won.tick) advance(baseline);
  expect(baseline.serial).toBe(won.serial);
  expect(won.cash - 160).toBeGreaterThan(baseline.cash);
  expect(won.leaked).toBeLessThan(baseline.leaked);
  const metrics = (s: Factory) => ({
    tick: s.tick,
    cash: s.cash,
    shipped: s.delivered.part,
    leaked: s.leaked,
    rejected: s.rejected,
    discard: s.discarded.part,
    manufactured: s.serial,
  });
  await writeFile(
    t.outputPath("comparison.json"),
    JSON.stringify(
      {
        evaluation,
        start: metrics(start),
        bypass: metrics(baseline),
        deployed: metrics(won),
      },
      null,
      2,
    ),
  );
  await put(p, "発電機", 59);
  await put(p, "計算ノード", 65);
  await put(p, "廃棄箱", 28);
  await put(p, "画像ゲート", 16);
  await put(p, "加工機", 15);
  await put(p, "精錬炉", 14);
  await put(p, "採掘機", 13);
  await p.locator("#pause").click();
  await expect(p.locator("#sales")).toContainText("部品出荷港 2", {
    timeout: 20000,
  });
  // Observe a full second window after both ports have started, not just installed assets.
  await expect
    .poll(
      async () => {
        const v = await save(p);
        return v.tick - won.tick;
      },
      { timeout: 30000, intervals: [1300] },
    )
    .toBeGreaterThanOrEqual(260);
  await p.locator("#pause").click();
  const end = await save(p);
  const rate = (a: Factory, b: Factory) =>
    (240 * (b.delivered.part - a.delivered.part)) / (b.tick - a.tick);
  expect(rate(won, end)).toBeGreaterThan(1.4 * rate(start, won));
  expect(
    Math.min(end.cells[17]!.entered, end.cells[45]!.entered),
  ).toBeGreaterThan(end.tick - 60);
  await writeFile(
    t.outputPath("capacity.json"),
    JSON.stringify(
      {
        onePerMinute: rate(start, won),
        twoPerMinute: rate(won, end),
        ports: [17, 45].map((i) => end.cells[i]!.entered),
        endTick: end.tick,
      },
      null,
      2,
    ),
  );
  expect(end.rejected).toBeGreaterThan(0);
  expect(end.discarded.part).toBeGreaterThan(0);
  expect(end.missed).toBe(0);
  expect(end.wins).toBe(1);
  await p.mouse.move(665, 325);
  await p.mouse.wheel(0, 50);
  await p.mouse.move(20, 120);
  await p.waitForTimeout(350);
  await shot(p, t, "05-expanded");
  await t.attach("end-state", {
    body: JSON.stringify(end),
    contentType: "application/json",
  });
  // Abort a later real slot write: previous factory AND weights must survive.
  await put(p, "発電機", 0);
  await p.evaluate(() => {
    const orig = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const r = orig.apply(this, args);
      this.transaction.abort();
      IDBObjectStore.prototype.put = orig;
      return r;
    };
  });
  await p.locator("#save").click();
  await expect(p.locator("#notice")).toContainText("保存失敗");
  await p.reload();
  await p.locator("#continue").click();
  await expect(tile(p, 0)).toHaveAttribute("aria-label", /空地/);
  await expect(p.locator("#job")).toContainText("v1 稼働");
  await expect(tile(p, 13)).toHaveAttribute("aria-label", /採掘機/);
  await expect(p.locator("#lot")).toContainText("品質契約達成");
  expect(errors).toEqual([]);
});
test("dedicated inspector: no learning or compute node required", async ({
  page: p,
}, t) => {
  await beforeInspection(p, t);
  await put(p, "精密検査", 43);
  await put(p, "出荷港", 55);
  await p.locator("#archiveButton").click();
  await p.locator("#order").click();
  await expect(p.locator("#lot")).toContainText("品質契約達成", {
    timeout: 60000,
  });
  const end = await save(p);
  expect(end.version).toBe(0);
  expect(end.rejected).toBeGreaterThan(0);
  expect(end.wins).toBe(1);
  await shot(p, t, "precision");
});
