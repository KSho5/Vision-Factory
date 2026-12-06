// Two local Vite servers: the e5346c0 factory and current checkout, in that order.
// Ephemeral storage, explicit camera test subjects only; no fixture bundled in the game.
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
const [legacy = "http://127.0.0.1:5181", current = "http://127.0.0.1:5180"] =
  process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.on("dialog", (d) => d.accept());
  await p.goto(legacy);
  await p.locator("#speed").click();
  await p.locator("#speed").click();
  const put = async (k, i) => {
    await p.locator("#palette button").filter({ hasText: k }).click();
    await p.locator(`[data-i="${i}"]`).click();
  };
  await put("精錬炉", 38);
  await expect(p.locator("#goal")).toContainText("部品を出荷", {
    timeout: 40000,
  });
  await put("加工機", 40);
  await expect(p.locator("#order")).toBeVisible({ timeout: 40000 });
  await put("画像ゲート", 42);
  await put("廃棄箱", 54);
  await put("計算ノード", 66);
  await p.locator("#train").click();
  await p.locator("#deploy").click({ timeout: 120000 });
  await expect(p.locator("#job")).toContainText("配備完了");
  await p.locator("#pause").click();
  await p.locator("#save").click();
  await expect(p.locator("#notice")).toContainText("工場を保存");
  const probe = async (modern) =>
    p.evaluate(async (modern) => {
      const { readSlot } = await import("/src/yard-save.ts"),
        { reload, probability } = await import("/src/ml.ts"),
        { YardView } = await import("/src/factory-view.ts"),
        { appearance, build, neighbor } = await import("/src/factory.ts");
      const slot = await readSlot(),
        s = structuredClone(slot.state),
        m = await reload("image", slot.model);
      const canvas = document.createElement("canvas");
      canvas.style.cssText = "width:440px;height:280px";
      document.body.append(canvas);
      const v = new YardView(canvas, document.createElement("div"));
      for (let d = 0; d < 4; d++) {
        const i = neighbor(42, d);
        if (!s.cells[i]) build(s, i, "node", 0);
      }
      const cell = s.cells[42];
      cell.job = null;
      cell.out = null;
      const saved = {
        cash: slot.state.cash,
        tick: slot.state.tick,
        version: slot.state.version,
        cellCount: s.cells.length,
      };
      let samples = [],
        ok = 0,
        bad = 0,
        changed = 0;
      for (let dir = 0; dir < 4; dir++) {
        cell.dir = dir;
        for (let serial = 1; serial <= 20; serial++) {
          const item = {
            id: 990000 + serial,
            serial,
            sku: "part",
            quality: "raw",
            born: s.tick,
          };
          cell.input = [item];
          const rgb = v.capture(s, 42),
            score = probability(m, rgb);
          samples.push([
            Array.from(
              new Uint8Array(await crypto.subtle.digest("SHA-256", rgb)),
            ).join(","),
            score,
          ]);
          if (appearance(item).bad) bad++;
          if (score >= 0.5 === appearance(item).bad) ok++;
          if (modern) {
            v.draw(s, 0.25);
            v.shift(20, -5);
            v.scale(1.1, 10, 10);
            v.preview(42, "furnace", dir, true, 42, [{ cell: 42, ok: true }]);
            v.quality(serial % 2 === 0);
            v.draw(s, 0.5);
            const after = v.capture(s, 42);
            if (
              !after.every((b, i) => b === rgb[i]) ||
              probability(m, after) !== score
            )
              changed++;
            v.reset();
          }
        }
      }
      return { saved, samples, ok, bad, changed };
    }, modern);
  const old = await probe(false);
  // Preserve the exact origin/IDB (including binary weights) while serving the updated app.
  await p.route(`${legacy}/**`, async (r) => {
    const url = r.request().url().replace(legacy, current);
    await r.fulfill({ response: await r.fetch({ url }) });
  });
  await p.reload();
  await p.locator("#continue").click();
  await expect(p.locator("#job")).toContainText("v1 稼働");
  await p.locator("#pause").click();
  const now = await probe(true);
  assert.deepEqual(now.saved, old.saved);
  const changed = old.samples.filter(
    ([hash], i) => hash !== now.samples[i][0],
  ).length;
  console.log(
    JSON.stringify(
      {
        legacy: old.saved,
        samples: old.samples.length,
        defective: old.bad,
        legacyCorrect: old.ok,
        currentCorrect: now.ok,
        legacyRGBChanged: changed,
        viewRGBOrScoreChanged: now.changed,
      },
      null,
      2,
    ),
  );
  assert.equal(now.changed, 0);
  assert.equal(changed, 0);
  assert.deepEqual(old.samples, now.samples);
  assert(now.ok >= 76 && now.bad > 0);
} finally {
  await browser.close();
}
