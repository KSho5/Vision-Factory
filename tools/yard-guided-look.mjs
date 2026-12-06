// Replays visible recommendations at normal speed. This measures the route, not human discoverability.
import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
const [url = "http://localhost:5180", dir = "test-results/guided"] =
  process.argv.slice(2);
await mkdir(dir, { recursive: true });
const b = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }),
    events = [];
  p.on("dialog", async (d) => {
    record(d.message());
    await d.accept();
  });
  p.on("pageerror", console.error);
  await p.goto(url);
  await p.locator("#next").waitFor();
  await expect(p.locator("#speed")).toHaveText("1×");
  const t = Date.now();
  function record(stage) {
    events.push({ stage, seconds: (Date.now() - t) / 1000 });
    console.log(events.at(-1));
  }
  const shot = async (n) => {
    record(n);
    await p.screenshot({ path: `${dir}/${n}.jpg`, quality: 78 });
  };
  const place = async () => {
    const tag = p.locator('.anchor[data-tag]:not([data-tag=""])');
    await expect(tag).toHaveCount(1);
    const r = await tag.boundingBox();
    await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  };
  const next = p.locator("#next");
  await shot("arrival");
  await next.click();
  await shot("ghost");
  await place();
  await expect(p.locator("#goal")).toContainText("板を出荷", {
    timeout: 30000,
  });
  await shot("plate");
  await expect(next).toContainText("加工機", { timeout: 45000 });
  await next.click();
  await place();
  await shot("bay");
  for (let n = 0; n < 3; n++) {
    await expect(next).toContainText("ベルト");
    await next.click();
    await place();
  }
  await expect(next).toContainText("設備を確認");
  await next.click();
  await p.locator("#rotate").click();
  await p.locator("#closePanel").click();
  await shot("connected");
  await expect(next).toContainText("試験品", { timeout: 70000 });
  await next.click();
  await shot("audit");
  await p.locator("#aiMethod").click();
  await place();
  await next.click();
  await place();
  await expect(next).toContainText("計算ノード");
  await next.click(); // Node has no logistics ports: choose empty floor in this recorded view.
  await p.mouse.click(880, 540);
  await expect(next).toContainText("検査室");
  await next.click();
  await p.locator("#train").click();
  await shot("training");
  await p.locator("#closePanel").click();
  await p.locator("#inspectionButton").click();
  await expect(p.locator("#deploy")).toBeEnabled({ timeout: 150000 });
  await shot("candidate");
  await p.locator("#deploy").click();
  await expect(next).toContainText("契約条件");
  await next.click();
  await p.locator("#order").click();
  await shot("contract");
  await expect(p.locator("#lot")).toContainText("品質契約達成", {
    timeout: 205000,
  });
  await shot("won");
  await writeFile(`${dir}/events.json`, JSON.stringify(events, null, 2));
} finally {
  await b.close();
}
