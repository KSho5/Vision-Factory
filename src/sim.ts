// One object per seed/index; appearance is the only observation exposed to the renderer.
export function noise(seed: number, i: number) {
  let x = Math.imul(i + 1, 0x9e3779b1) ^ seed;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 2 ** 32;
}
export function specimen(seed: number, i: number, teacher?: boolean) {
  const bad = teacher ?? noise(seed, i * 5) < 0.29;
  return {
    bad,
    shape: {
      plug: !bad,
      angle: noise(seed, i * 5 + 1) * Math.PI,
      size: 0.9 + noise(seed, i * 5 + 2) * 0.16,
      offset: (noise(seed, i * 5 + 3) - 0.5) * 0.12,
      finish: noise(seed, i * 5 + 4),
    },
  };
}
export type Shape = ReturnType<typeof specimen>["shape"];
export const EYE = 32,
  FORK = 42,
  EXIT = 67,
  PERIOD = 9,
  LOT = 24;
export type Item = ReturnType<typeof specimen> & {
  id: number;
  age: number;
  route?: "ship" | "hold" | "bypass";
};
export const empty = () => ({
  good: 0,
  leak: 0,
  falseHold: 0,
  caught: 0,
  unknown: 0,
  total: 0,
});
export type Counts = ReturnType<typeof empty>;
function audit(c: Counts, item: Item, route: Item["route"]) {
  if (!route) throw Error("Missing routing decision");
  c.total++;
  if (route === "bypass") c.unknown++;
  c[
    route === "hold"
      ? item.bad
        ? "caught"
        : "falseHold"
      : item.bad
        ? "leak"
        : "good"
  ]++;
}
export class Line {
  tick = 0;
  next = 0;
  items: Item[] = [];
  paused = false;
  all = empty();
  current = empty();
  bypass = empty();
  first = 0;
  startTick = 0;
  endTick = 0;
  newLot() {
    this.first = this.next;
    this.startTick = this.tick;
    this.endTick = 0;
    this.current = empty();
    this.bypass = empty();
  }
  get admitted() {
    return Math.min(LOT, this.next - this.first);
  }
  decide(id: number, score: number | null, threshold: number) {
    const item = this.items.find((p) => p.id === id);
    if (
      !item ||
      item.age !== EYE ||
      item.route ||
      (score !== null && !Number.isFinite(score))
    )
      return false;
    item.route =
      score === null ? "bypass" : score >= threshold ? "hold" : "ship";
    return true;
  }
  step() {
    if (this.paused || this.items.some((p) => p.age === EYE && !p.route))
      return;
    if (this.tick++ % PERIOD === 0) {
      const id = this.next++;
      this.items.push({ id, age: 0, ...specimen(0x51a72, id) });
    }
    let capture: Item | undefined;
    for (const p of this.items) {
      p.age++;
      if (p.age === EYE) capture = p;
      if (p.age !== EXIT) continue;
      audit(this.all, p, p.route);
      // Matched counterfactual: bypass every member of the exact same cohort.
      // Both arms have identical transit ticks, no discards, buffering or early exits.
      if (p.id >= this.first && p.id < this.first + LOT) {
        audit(this.current, p, p.route);
        audit(this.bypass, p, "bypass");
        this.endTick = this.tick;
      }
    }
    this.items = this.items.filter((p) => p.age < EXIT);
    return capture;
  }
}
