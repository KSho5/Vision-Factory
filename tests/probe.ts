// Browser-only diagnostic entry, bundled in memory by Playwright, never part of dist/.
import { Station } from "../src/station";
import { reload, ready, probability, infer } from "../src/ml";
import { Line, type Item } from "../src/sim";
import { World } from "../src/world";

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
    const score = probability(m, rgb);
    l.compute.submit(p.id, 16, threshold, 1);
    l.compute.reply(p.id, score);
    while (!p.route) l.step();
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
  // Delay delivery (not prediction) of a real CPU output beyond the fork.
  const line = new Line();
  let deliver!: () => void;
  const device = new Promise<void>((r) => (deliver = r));
  const station = new Station(line, async (...args) => {
    const score = await infer(...args);
    await device;
    return score;
  });
  let observed: Item | undefined;
  while (!line.waiting) {
    const p = line.step();
    if (!p) continue;
    if (observed) {
      p.cause = "bypass";
      continue;
    }
    observed = p;
    world.sync(line.items);
    station.capture(
      p,
      m,
      7,
      1,
      () => world.capture(),
      () => {},
    );
  }
  const tick = line.tick;
  line.step();
  if (line.tick !== tick || !station.references(m))
    throw Error("device wait advanced or lost model");
  deliver();
  while (!station.idle) await new Promise((r) => setTimeout(r, 0));
  line.step();
  station.pump();
  if (observed?.route !== "ship" || station.references(m))
    throw Error("late real prediction lost");
  // Capture retry must not advance time, double-enqueue, or switch model/threshold.
  let p: Item | undefined;
  while (!p) p = line.step();
  world.sync(line.items);
  let once = true;
  station.capture(
    p,
    m,
    8,
    0,
    () => {
      if (once) {
        once = false;
        throw Error("test capture fault");
      }
      return world.capture();
    },
    () => {},
  );
  if (!station.fault) throw Error("missing capture fault");
  station.retry();
  while (!station.idle) await new Promise((r) => setTimeout(r, 0));
  while (!p.route) {
    const next = line.step();
    if (next) next.cause = "bypass";
  }
  if (p.route !== "hold" || station.processed !== 2)
    throw Error("retry did not route exactly once");
  // Two distinct recoverable failures before the first decision: camera on
  // the next item and device completion on the previous item. Neither lost.
  const brokenLine = new Line();
  let fail!: () => void;
  const lateError = new Promise<void>((r) => (fail = r));
  const broken = new Station(brokenLine, async (...args) => {
    await infer(...args);
    await lateError;
    throw Error("test device fault");
  });
  let first: Item | undefined, second: Item | undefined;
  while (!second) {
    const item = brokenLine.step();
    if (!item) continue;
    world.sync(brokenLine.items);
    broken.capture(
      item,
      m,
      1,
      0.5,
      () => {
        if (first) throw Error("test camera fault");
        return world.capture();
      },
      () => {},
    );
    if (first) second = item;
    else first = item;
  }
  fail();
  while (!broken.idle) await new Promise((r) => setTimeout(r, 0));
  if (broken.fault?.item !== second) throw Error("lost camera fault");
  broken.skip();
  if (broken.fault?.item !== first) throw Error("lost device fault");
  broken.skip();
  while (brokenLine.all.total < 2) {
    const next = brokenLine.step();
    if (next) next.cause = "bypass";
  }
  if (
    brokenLine.all.error !== 2 ||
    brokenLine.all.caught ||
    brokenLine.all.falseHold
  )
    throw Error("error counted as prediction");
  m.dispose();
  world.renderer.dispose();
  return result;
}
probe()
  .then((result) => (document.body.textContent = JSON.stringify(result)))
  .catch((e) => (document.body.textContent = String(e)));
