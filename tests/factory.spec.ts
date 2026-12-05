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
async function put(p: Page, name: string, i: number) {
  await p.locator("#palette button").filter({ hasText: name }).click();
  await tile(p, i).click();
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
  await tile(p, 38).hover();
  await shot(p, t, "02-preview");
  await p.locator("#rotate").click();
  await put(p, "精錬炉", 38);
  await p.locator("#speed").click();
  await p.locator("#speed").click();
  await p.locator("#pause").click();
  await expect(tile(p, 37)).toHaveClass(/jam/);
  await shot(p, t, "03-blocked");
  await p.locator("#inspect").click();
  await tile(p, 38).click();
  for (let i = 0; i < 3; i++) await p.locator("#rotate").click();
  await expect(p.locator("#goal")).toContainText("部品を出荷", {
    timeout: 60000,
  });
  await put(p, "加工機", 40);
  await expect(p.locator("#order")).toBeVisible({ timeout: 60000 });
  await shot(p, t, "04-parts");
}
test("continuous bent belt merges a second mine and feeds a fork", async ({
  page: p,
}, t) => {
  await open(p);
  await put(p, "採掘機", 13);
  await p.locator("#palette button").filter({ hasText: "ベルト" }).click();
  await tile(p, 14).hover();
  await p.mouse.down();
  await tile(p, 15).hover();
  await tile(p, 27).hover();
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
  await p.locator("#train").click();
  await put(p, "出荷港", 14);
  await expect(p.locator("#deploy")).toBeEnabled({ timeout: 120000 });
  await p.locator("#pause").click();
  const start = await save(p);
  const evaluation = await p.locator("#job").innerText();
  await p.locator("#deploy").click();
  await expect(p.locator("#job")).toContainText("配備完了");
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
  await put(p, "採掘機", 13);
  const end = await save(p);
  expect(end.rejected).toBeGreaterThan(0);
  expect(end.discarded.part).toBeGreaterThan(0);
  expect(end.missed).toBe(0);
  expect(end.wins).toBe(1);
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
