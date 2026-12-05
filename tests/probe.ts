// Browser-only diagnostic entry, bundled in memory by Playwright, never part of dist/.
import { reload, ready } from "../src/ml";
import { Line, type Item } from "../src/sim";
import { World } from "../src/world";
import { inspect } from "../src/inspection";
async function probe() {
  await ready();
  const m = await reload();
  const world = new World(document.createElement("canvas"));
  const run = (alter: boolean, threshold: number) => {
    const l = new Line();
    let p: Item | undefined;
    while (!p) p = l.step();
    if (alter) {
      p.id += 100000;
      p.bad = !p.bad;
    } // retain appearance, lie to the audit and correlator
    world.sync(l.items);
    const rgb = world.capture();
    const score = inspect(l, p.id, rgb, m, threshold);
    return { rgb, score, route: p.route };
  };
  const a = run(false, 0.5),
    b = run(true, 0.5),
    pass = run(false, 1),
    hold = run(false, 0);
  const result = {
    identical: a.rgb.every((v, i) => v === b.rgb[i]),
    score: a.score,
    other: b.score,
    sameRoute: a.route === b.route,
    pass: pass.route,
    hold: hold.route,
  };
  m.dispose();
  world.renderer.dispose();
  return result;
}
probe()
  .then((result) => (document.body.textContent = JSON.stringify(result)))
  .catch((e) => (document.body.textContent = String(e)));
