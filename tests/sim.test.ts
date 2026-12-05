import test from "node:test";
import assert from "node:assert/strict";
import { Line, LOT, EXIT, PERIOD } from "../src/sim";
import { Compute } from "../src/compute";
// Synthetic scores and completion order only here; browser tests use the real models.
test("completion on arrival tick wins; late real reply waits without repeating tick, admits or costs", () => {
  const l = new Line();
  l.compute.power = 1;
  l.compute.training = 100;
  while (!l.step()) {}
  const p = l.items[0];
  l.compute.submit(p.id, 10, 0.5, 3);
  while (!l.waiting) {
    const next = l.step();
    if (next) next.cause = "bypass";
  }
  const t = l.tick,
    n = l.next,
    w = l.compute.training;
  l.step();
  assert.deepEqual([l.tick, l.next, l.compute.training], [t, n, w]);
  assert.equal(p.age, l.fork);
  l.paused = true;
  assert.ok(l.compute.reply(p.id, 0.5));
  assert.equal(l.compute.reply(p.id, 0.1), false);
  l.step();
  assert.equal(l.tick, t);
  l.paused = false;
  l.step();
  assert.equal(p.route, "hold");
  assert.equal(l.tick, t + 1);
  assert.equal(l.compute.reply(p.id, 0.8), false);
});
test("bounded FIFO, out-of-order completion, residual training, pinned threshold, cancellation and stale results", () => {
  const replay = (order: number[]) => {
    const c = new Compute(2);
    c.power = 3;
    c.training = 12;
    assert.ok(c.submit(1, 2, 0.6, 4));
    assert.ok(c.submit(2, 2, 0.4, 5));
    assert.equal(c.submit(3, 1, 0.1, 6), false);
    order.forEach((i) => c.reply(i, 0.5));
    c.progress();
    const first = c.take(1);
    assert.equal(c.training, 12);
    c.progress();
    assert.equal(c.training, 10);
    return [first, c.take(2)];
  };
  assert.deepEqual(replay([1, 2]), replay([2, 1]));
  assert.deepEqual(
    replay([2, 1]).map((r) => r?.hold),
    [false, true],
  );
  const l = new Line();
  while (!l.step()) {}
  const p = l.items[0];
  l.compute.submit(p.id, 1, 0.5, 1);
  while (!l.waiting) {
    const next = l.step();
    if (next) next.cause = "bypass";
  }
  l.paused = true;
  l.cancel(p, "cancel");
  assert.equal(l.waiting, undefined);
  assert.equal(l.compute.reply(p.id, 0.99), false);
  assert.equal(p.route, "hold");
});
test("matched production lots: low power quarantines without counting detections, bypass accounting exact", () => {
  const run = (mode: "low" | "high" | "bypass") => {
    const l = new Line();
    l.compute.power = mode === "low" ? 1 : 16;
    for (let i = 0; i < 500; i++) {
      if (i === 75) l.newLot();
      const p = l.step();
      if (p) {
        if (mode === "bypass") p.cause = "bypass";
        else {
          l.compute.submit(p.id, 16, 0.5, 1);
          l.compute.reply(p.id, 0.1);
        }
      }
    }
    return l;
  };
  const lo = run("low"),
    hi = run("high"),
    base = run("bypass");
  assert.deepEqual(hi.bypass, base.current);
  assert.equal(lo.current.deadline, LOT);
  assert.equal(lo.current.caught, 0);
  assert.ok(hi.current.good > lo.current.good);
  assert.equal(hi.all.total + hi.items.length, hi.next);
  assert.equal(hi.endTick, (hi.first + LOT - 1) * PERIOD + EXIT);
});
