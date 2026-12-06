// Recorded screen-space actions at 1280x720. Rerun on a new profile; no cell IDs,
// save injection, speed changes or simulation access. Not a blind human evaluation.
import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
const [url = "http://localhost:5180", dir = "test-results/first-look"] =
  process.argv.slice(2);
await mkdir(dir, { recursive: true });
const b = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  p.on("dialog", (d) => d.accept());
  await p.goto(url);
  await expect(p.locator("#cash")).toContainText("CR");
  await expect(p.locator("#speed")).toHaveText("1×");
  await p.waitForTimeout(650);
  const shot = (n) => p.screenshot({ path: `${dir}/${n}.jpg`, quality: 78 });
  await shot("arrival");
  const fps = p.evaluate(
    () =>
      new Promise((resolve) => {
        let dt = [],
          last = performance.now();
        function frame(now) {
          if (now > last) dt.push(now - last);
          last = now;
          if (dt.length < 120) requestAnimationFrame(frame);
          else {
            dt.sort((a, b) => a - b);
            resolve({ median: dt[60], p95: dt[114] });
          }
        }
        requestAnimationFrame(frame);
      }),
  );
  // Preserve the 1B recording; in 1C use its primary action and the new field bounds.
  const current = await p.locator("#next").isVisible();
  const [x, y] = current ? [333, 288] : [405, 255];
  if (current) await p.locator("#next").click();
  else
    await p
      .getByRole("button", { name: /^精錬炉/ })
      .last()
      .click();
  await p.mouse.move(x, y);
  await expect(p.locator("#preview")).toContainText("入口○");
  await shot("ghost");
  await p.keyboard.press("r");
  await expect(p.locator("#preview")).toContainText("入口未接続");
  await p.mouse.click(x, y);
  await expect(p.locator("#tip")).toContainText(
    current ? "進めません" : "停止",
    { timeout: 9000 },
  );
  await shot("jam");
  await p.locator("#inspect").click();
  await p.mouse.click(x, y - 29);
  await expect(p.locator("#detail")).toContainText("精錬炉");
  for (let j = 0; j < 3; j++) await p.keyboard.press("r");
  await expect(p.locator("#stats")).toContainText(/板 [1-9]/, {
    timeout: 12000,
  });
  if (current) await p.locator("#closePanel").click();
  await p.mouse.move(680, 299);
  await p.mouse.wheel(0, -160);
  await p.keyboard.down("Shift");
  await p.mouse.down();
  await p.mouse.move(722, 322, { steps: 5 });
  await p.mouse.up();
  await p.keyboard.up("Shift");
  await shot("near");
  await p.locator("#reset").click();
  const input = p.evaluate(
    () =>
      new Promise((resolve) =>
        document.getElementById("yard").addEventListener(
          "pointermove",
          (e) => {
            requestAnimationFrame(() =>
              requestAnimationFrame(() =>
                resolve(performance.now() - e.timeStamp),
              ),
            );
          },
          { once: true },
        ),
      ),
  );
  await p.mouse.move(535, 284);
  const inputMs = await input;
  await p.waitForTimeout(700);
  const clip = { x: 270, y: 175, width: 700, height: 210 };
  const frameTimes = [];
  for (let n = 0; n < 6; n++) {
    frameTimes.push(await p.evaluate(() => performance.now()));
    await p.screenshot({ path: `${dir}/move-${n}.jpg`, quality: 72, clip });
    await p.waitForTimeout(80);
  }
  const result = {
    viewport: [1280, 720],
    browser: b.version(),
    speed: 1,
    frameMs: await fps,
    inputToSecondFrameMs: inputMs,
    sequenceMs: frameTimes.map((v) => Math.round(v - frameTimes[0])),
  };
  await writeFile(`${dir}/observed.json`, JSON.stringify(result, null, 2));
  console.log(result);
} finally {
  await b.close();
}
