import test from "node:test";
import assert from "node:assert/strict";
import {
  newFactory,
  build,
  advance,
  rotate,
  remove,
  type Kind,
} from "../src/factory";
import { guide } from "../src/yard-guide";
import { leg } from "../src/yard-route";
const next = (s: ReturnType<typeof newFactory>) =>
  guide(s, !!s.version, false, false, 0);
const run = (s: ReturnType<typeof newFactory>, n: number) => {
  while (n--) advance(s);
};
function line() {
  const s = newFactory();
  build(s, 38, "furnace", 0);
  run(s, 90);
  build(s, 40, "press", 0, true);
  run(s, 170);
  return s;
}
test("recommendation constructs a parallel return and real deliveries unlock inspection", () => {
  const s = newFactory();
  assert.equal(next(s).tool, "furnace");
  build(s, 38, "furnace", 0);
  run(s, 90);
  const added: Kind[] = [];
  for (let n = 0; n < 8; n++) {
    const g = next(s);
    if (g.tool) {
      assert(build(s, g.target, g.tool, g.dir!, true));
      added.push(g.tool);
    } else if (g.action === "inspect")
      rotate(s, g.target, (s.cells[g.target]!.dir + 1) % 4);
    else break;
  }
  assert(
    added.includes("press") && added.filter((k) => k === "belt").length >= 2,
  );
  run(s, 190);
  assert(s.tech.includes("cnn.image.v1"));
  assert.equal(next(s).action, "inspection");
});
test("inactive first furnace, unrelated jam, historical sales or a full belt do not replace present topology", () => {
  const s = line();
  build(s, 0, "furnace", 3);
  build(s, 13, "mine", 3);
  run(s, 40);
  assert.equal(next(s).action, "inspection");
  rotate(s, 40, 1);
  assert.notEqual(next(s).action, "inspection");
  rotate(s, 40, 0);
  assert.equal(next(s).action, "inspection");
  remove(s, 38, true);
  assert.notEqual(next(s).action, "inspection");
});
test("reject sink must accept parts; a connected dedicated line needs no model or node", () => {
  const s = line();
  build(s, 42, "gate", 0, true);
  build(s, 54, "furnace", 1);
  assert.equal(next(s).target, 54);
  remove(s, 54, true);
  assert.equal(next(s).tool, "bin");
  build(s, 54, "bin", 0);
  assert.equal(next(s).tool, "node");
  s.cash += 500;
  build(s, 12, "generator", 0);
  build(s, 13, "mine", 0);
  build(s, 14, "furnace", 0);
  build(s, 15, "press", 0);
  build(s, 16, "precise", 0);
  build(s, 28, "bin", 0);
  build(s, 17, "dock", 0);
  assert.equal(next(s).action, "archive");
  s.cells[17]!.contract = false;
  assert.equal(next(s).target, 17);
});
test("no affordable ghost, pause and power are explicit; cycles terminate without shipment", () => {
  const s = newFactory();
  s.cash = 0;
  assert.match(next(s).hint, /資金不足/);
  s.cash = 800;
  build(s, 38, "furnace", 0);
  assert.equal(guide(s, false, false, false, 0, true).action, "resume");
  const t = line();
  build(t, 42, "gate", 0, true);
  build(t, 54, "bin", 0);
  build(t, 5, "node", 0);
  build(t, 0, "furnace", 0);
  build(t, 1, "press", 0);
  assert.equal(next(t).tool, "generator");
  for (const [i, d] of [
    [51, 0],
    [52, 1],
    [64, 2],
    [63, 3],
  ])
    build(t, i, "belt", d);
  const loop = leg(t, 50, 0, "part");
  assert.equal(loop.ends.length, 0);
  assert(loop.belts.length <= 5);
});
