import test from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  build,
  remove,
  rotate,
  settle,
  startLot,
  grid,
  observations,
  observe,
  newFactory,
  type Factory,
  type SKU,
  type Cargo,
} from "../src/factory";
const run = (s: Factory, n: number) => {
  while (n-- > 0) advance(s);
};
function balance(s: Factory) {
  const weights: Record<SKU, number> = { ore: 1, plate: 2, part: 4 };
  let sum = 0;
  const ids = new Set<number>();
  for (const c of s.cells) {
    if (c)
      for (const p of [...c.input, ...(c.out ? [c.out] : [])]) {
        assert(!ids.has(p.id));
        ids.add(p.id);
        sum += weights[p.sku];
      }
  }
  for (const k of Object.keys(weights) as SKU[])
    sum += (s.delivered[k] + s.discarded[k]) * weights[k];
  assert.equal(sum, s.mined);
}
test("two simultaneous gates: one node misses the second deadline, two nodes meet both", () => {
  const s = newFactory();
  s.tech.push("cnn.image.v1");
  s.version = 1;
  assert(build(s, 0, "node", 0));
  for (const i of [2, 5]) {
    assert(build(s, i, "gate", 0));
    const p: Cargo = {
      id: s.next++,
      sku: "part",
      serial: ++s.serial,
      born: 0,
      quality: "raw",
    };
    s.cells[i]!.input.push(p);
    observe(s, i, 0.1);
  }
  const two = structuredClone(s);
  assert(build(two, 8, "node", 0));
  run(s, 2);
  run(two, 2);
  assert.equal(s.missed, 1);
  assert.equal(two.missed, 0);
  assert.equal(s.cells[5]!.out!.quality, "reject");
  assert.equal(two.cells[5]!.out!.quality, "pass");
});
function production() {
  const s = newFactory();
  assert(build(s, 38, "furnace", 0));
  run(s, 230);
  assert(s.tech.includes("press"));
  assert(build(s, 40, "press", 0, true));
  run(s, 260);
  assert(s.tech.includes("cnn.image.v1"));
  balance(s);
  return s;
}
test("spatial recipes, finite backlog, full refund and restart (including empty treasury)", () => {
  const s = production();
  const earned = s.cash;
  assert(remove(s, 42, true));
  run(s, 200);
  const stopped = s.mined;
  run(s, 200);
  assert.equal(s.mined, stopped);
  assert(!remove(s, 37, true));
  assert(build(s, 42, "belt", 0));
  assert(s.cash >= earned);
  run(s, 200);
  assert(s.mined > stopped);
  balance(s);
  const poor = newFactory();
  poor.cash = 0;
  for (let i = 38; i < 45; i++) assert(remove(poor, i, true));
  for (let i = 38; i < 45; i++) assert(build(poor, i, "belt", 0));
  assert.equal(poor.cash, 0);
  run(poor, 60);
  assert(poor.cash > 0);
  balance(poor);
});
test("dedicated quality lot pays once. Old stock and bypass cannot fill it", () => {
  const s = production();
  startLot(s);
  run(s, 721);
  assert.equal(s.wins, 0);
  assert.equal(s.lot, null);
  assert(build(s, 42, "precise", 0, true));
  assert(build(s, 54, "dock", 0));
  startLot(s);
  run(s, 720);
  assert.equal(s.wins, 1);
  assert(s.rejected > 0);
  const cash = s.cash;
  settle(s);
  assert.equal(s.cash, cash);
  balance(s);
  startLot(s);
  run(s, 100);
  const partial = s.lot!.n;
  const before = s.cash;
  settle(s);
  assert.equal(s.cash, before + 8 * partial);
  settle(s);
  assert.equal(s.cash, before + 8 * partial);
});
test("display receipts aggregate actual market sales, not unliquidated contracts or bonuses", () => {
  const s = production();
  assert(build(s, 42, "precise", 0, true));
  assert(build(s, 54, "bin", 0));
  startLot(s);
  const cash = s.cash;
  const receipts: import("../src/factory").Dispatch[] = [];
  for (let t = 0; t < 300; t++) {
    advance(s, receipts);
    if (s.lot!.n >= 3) break;
  }
  assert.equal(s.lot!.n, 3);
  assert.equal(receipts.filter((r) => r.held).length, 3);
  assert.equal(
    receipts.reduce((sum, r) => sum + r.cash, 0),
    s.cash - cash,
  );
  assert(receipts.every((r) => r.dock === 45 && r.sku === "part"));
});
test("virtual inspection survives a snapshot, honors node removal and old model score", () => {
  const s = production();
  assert(build(s, 42, "gate", 0, true));
  assert(build(s, 54, "bin", 0));
  assert(build(s, 60, "node", 0));
  s.version = 1;
  s.training = 1000;
  while (!observations(s).length) advance(s);
  const left = s.training;
  observe(s, 42, 0.1);
  advance(s);
  assert.equal(s.training, left);
  assert.equal(s.cells[42]!.job!.remaining, 8);
  const snapshot = structuredClone(s);
  advance(s);
  advance(snapshot);
  assert.deepEqual(snapshot, s);
  assert.equal(s.missed, 0);
  while (!observations(s).length) advance(s);
  observe(s, 42, 0.9);
  s.version++;
  const clone = structuredClone(s);
  assert(remove(clone, 60));
  run(clone, 2);
  assert.equal(clone.missed, 1);
  run(s, 2);
  assert.equal(s.missed, 0);
  assert(s.rejected > 0);
  balance(s);
});
test("real routing: two outgoing legs, merge back into one dock; power shortage slows the same recipe", () => {
  const s = newFactory();
  assert(build(s, 40, "fork", 0, true));
  for (const [i, d] of [
    [52, 0],
    [53, 0],
    [54, 3],
  ])
    assert(build(s, i, "belt", d));
  run(s, 300);
  assert(s.cells[54]!.entered > 0);
  assert(s.cells[42]!.last === 41 || s.cells[42]!.last === 54);
  balance(s);
  const normal = structuredClone(s);
  s.cash += 1200;
  for (let i = 0; i < 8; i++) assert(build(s, i, "furnace", 0));
  assert(grid(s).demand > grid(s).supply);
  run(s, 500);
  run(normal, 500);
  assert(normal.delivered.ore > s.delivered.ore);
  balance(s);
});
test("occupied removal requires confirmation and cannot double refund; illegal placement is inert", () => {
  const s = newFactory(),
    before = structuredClone(s);
  assert(!remove(s, 40));
  assert(!build(s, 40, "furnace", 0));
  assert(!build(s, 1, "mine", 0));
  assert(!build(s, 3, "press", 0));
  assert(!build(s, 3, "furnace", 9));
  rotate(s, 37, 2);
  assert.deepEqual(s, before);
  assert(remove(s, 40, true));
  assert.equal(s.discarded.ore, 1);
  assert(!remove(s, 40, true));
  assert.equal(s.cash, 802);
  balance(s);
});
