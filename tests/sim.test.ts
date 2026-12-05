import test from "node:test";
import assert from "node:assert/strict";
import { Line, LOT, EYE, EXIT, PERIOD } from "../src/sim";
// Explicit synthetic predictions to exercise control only. Browser tests exercise real CNN.
test("frozen capture, pause, stable threshold decision, stale and duplicate replies", () => {
  const l = new Line();
  while (!l.step()) {}
  const p = l.items[0];
  assert.equal(p.age, EYE);
  const t = l.tick;
  l.step();
  assert.equal(l.tick, t);
  l.paused = true;
  assert.equal(l.decide(p.id + 1, 0.9, 0.5), false);
  assert.equal(l.decide(p.id, NaN, 0.5), false);
  assert.equal(l.decide(p.id, 0.6, 0.5), true);
  assert.equal(l.decide(p.id, 0.6, 0.8), false);
  l.step();
  assert.equal(l.tick, t);
  l.paused = false;
  l.step();
  assert.equal(p.route, "hold");
  assert.equal(l.tick, t + 1);
});
test("one terminal audit per admission; matched bypass equals a separate unchecked replay", () => {
  const run = (inspect: boolean) => {
    const l = new Line();
    for (let i = 0; i < 500; i++) {
      if (i === 75) l.newLot();
      const p = l.step();
      if (p) l.decide(p.id, inspect ? 0.7 : null, 0.5);
    }
    return l;
  };
  const actual = run(true),
    base = run(false);
  assert.deepEqual(actual.bypass, base.current);
  assert.equal(actual.all.total + actual.items.length, actual.next);
  assert.equal(actual.current.total, LOT);
  assert.equal(actual.current.falseHold + actual.current.caught, LOT);
  assert.equal(actual.endTick, base.endTick);
  assert.equal(actual.endTick, (actual.first + LOT - 1) * PERIOD + EXIT);
});
