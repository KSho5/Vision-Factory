import { test, expect, type Page, type TestInfo } from "@playwright/test";
import type { Factory } from "../src/factory";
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
  await p.locator("#deploy").click();
  await expect(p.locator("#job")).toContainText("配備完了");
  await p.locator("#order").click();
  await expect(p.locator("#lot")).toContainText("品質契約達成", {
    timeout: 60000,
  });
  await put(p, "採掘機", 13);
  await p.locator("#pause").click();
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
  await p.reload();
  await p.locator("#continue").click();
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
